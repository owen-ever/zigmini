import re,json,hashlib,os,shutil,sys
W,R,STOCK,MAN=sys.argv[1:5]
m=json.load(open(MAN)); out=os.path.join(R,'rederive','nm-'+str(m['revision']))
if os.path.exists(out): shutil.rmtree(out)
h=lambda p: hashlib.sha256(open(p,'rb').read()).hexdigest() if os.path.exists(p) else None
cur={}
ob=0
for f in m['files']:
    src=os.path.join(STOCK,f['path']); b=open(src,'rb').read()
    if hashlib.sha256(b).hexdigest()!=f['originalSha256']: ob+=1; print('ORIG MISMATCH',f['path'])
    cur[f['path'][13:]]=b.decode('utf-8')
print('rev',m['revision'],'patches',len(m['patches']),'files',len(m['files']),'original mismatches',ob)
def apply(patch,cur):
    L=patch.split('\n'); assert L.pop()==''; i=0
    while i<len(L):
        hd=L[i]; i+=1
        if hd.startswith('diff ') or hd.startswith('index ') or hd=='': continue
        assert hd.startswith('--- a/'),hd
        path=hd[6:].split('\t')[0]; nx=L[i]; i+=1; assert nx[6:].split('\t')[0]==path
        if L[i]=='@@ replace @@':
            t=cur[path]
            while i<len(L) and L[i]=='@@ replace @@':
                old=L[i+1][1:]; new=L[i+2][1:]; assert t.count(old)==1,('replace',path); t=t.replace(old,new,1); i+=3
            cur[path]=t; continue
        src=re.findall(r'[^\n]*\n|[^\n]+$',cur[path]); outl=[]; c=0
        while i<len(L) and L[i].startswith('@@ '):
            mm=re.match(r'^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@',L[i]); i+=1
            oa=max(0,int(mm[1])-1); na=max(0,int(mm[3])-1); oc=int(mm[2] or 1); nc=int(mm[4] or 1)
            assert oa>=c; outl+=src[c:oa]; c=oa; assert len(outl)==na,('offset',path)
            rm=ad=0
            while rm<oc or ad<nc:
                ln=L[i]; i+=1; k=ln[0]; tx=ln[1:]+'\n'
                if i<len(L) and L[i]=='\\ No newline at end of file': tx=tx[:-1]; i+=1
                if k!='+': assert src[c]==tx,('context',path,c); c+=1; rm+=1
                if k!='-': outl.append(tx); ad+=1
        outl+=src[c:]; cur[path]=''.join(outl)
touched=set()
for p in m['patches']:
    txt=open(os.path.join(W,'host/omo-check/patches',p)).read()
    touched|={'node_modules/'+l[6:].split('\t')[0] for l in txt.split('\n') if l.startswith('+++ b/')}
    apply(txt,cur)
bad=[f['path'] for f in m['files'] if hashlib.sha256(cur[f['path'][13:]].encode()).hexdigest()!=f['patchedSha256']]
print('patched mismatches',len(bad),bad[:5])
print('touched-not-listed',sorted(touched-{f['path'] for f in m['files']}),'listed-not-touched',len({f['path'] for f in m['files']}-touched))
