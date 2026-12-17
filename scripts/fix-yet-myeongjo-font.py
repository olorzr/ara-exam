# 나눔명조 옛한글 OTF → 크롬이 여는 woff2. 윤곽은 그대로, 깨진 힌트 명령 하나와 OS/2 글자 번호·이름만 고친다
import sys
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import RecordingPen
src,out=sys.argv[1:3]
# 글꼴 안 이름 — 수정본은 원래 이름(Nanum…)을 쓸 수 없다(OFL). 다른 곳에 넣을 판은 셋째 인자로 이름을 바꾼다
FAMILY=sys.argv[3] if len(sys.argv)>3 else 'AraExam Yet Myeongjo'; PS=FAMILY.replace(' ','')
f=TTFont(src); cmap=f.getBestCmap(); rmap={v:k for k,v in cmap.items()}
def drawing(font,g):
    p=RecordingPen(); font.getGlyphSet()[g].draw(p); return p.value
t=f['CFF '].cff.topDictIndex[0]; cs=t.CharStrings; fixed=[]
for g in f.getGlyphOrder():
    c=cs[g]; c.decompile(); p=c.program
    if any(x in('hintmask','cntrmask') for x in p if isinstance(x,str)) and not any(x in('hstem','vstem','hstemhm','vstemhm') for x in p if isinstance(x,str)):
        before=drawing(f,g); i=next(i for i,x in enumerate(p) if x in('hintmask','cntrmask'))
        print('bad',g,hex(rmap.get(g,0)),chr(rmap.get(g,32)),'advance',f['hmtx'][g],p[max(0,i-8):i+10])
        fixed.append((g,before)); q=list(p); k=i
        # 명령과 그 뒤 마스크 바이트를 함께 걷는다
        del q[k:k+2 if k+1<len(q) and isinstance(q[k+1],bytes) else k+1]
        c.setProgram(q) if hasattr(c,'setProgram') else setattr(c,'program',q); c.bytecode=None
        print('  ->',q[max(0,k-8):k+8]); print('same outline',drawing(f,g)==before, len(before))
o=f['OS/2']; cps=cmap.keys(); o.usFirstCharIndex=min(min(cps),0xFFFF); o.usLastCharIndex=min(max(cps),0xFFFF)
name=f['name']
for r in list(name.names):
    a=(r.platformID,r.platEncID,r.langID); i=r.nameID
    v={1:FAMILY,2:'Regular',3:PS+'; NanumMyeongjoOTF-YetHangul, one broken hint operator repaired',4:FAMILY,6:PS}.get(i)
    if v: name.setName(v,i,*a)
    elif i in(16,17,18,20,21,22): name.removeNames(i,*a)
c=f['CFF '].cff; c.fontNames=[PS]
for k in('FullName','FamilyName'): t.rawDict[k]=FAMILY; setattr(t,k,FAMILY)
f.flavor='woff2'; f.save(out)
A=TTFont(src); B=TTFont(out); ga,gb=A.getGlyphSet(),B.getGlyphSet(); diff=0
for g in A.getGlyphOrder():
    p,q=RecordingPen(),RecordingPen(); ga[g].draw(p); gb[g].draw(q)
    if p.value!=q.value or A['hmtx'][g]!=B['hmtx'][g]: diff+=1
print('glyphs',len(A.getGlyphOrder()),'outline/width diffs',diff,'cmap same',A.getBestCmap()==B.getBestCmap(),'GSUB same',A.getTableData('GSUB')==B.getTableData('GSUB'))
