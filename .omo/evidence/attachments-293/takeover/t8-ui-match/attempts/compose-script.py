import struct,zlib,sys
def rd(p):
    d=open(p,'rb').read();i=8;idat=b''
    while i<len(d):
        n=struct.unpack('>I',d[i:i+4])[0];t=d[i+4:i+8];b=d[i+8:i+8+n];i+=12+n
        if t==b'IHDR': w,h,bd,ct=struct.unpack('>IIBB',b[:10])
        if t==b'IDAT': idat+=b
    bpp={2:3,6:4}[ct];raw=zlib.decompress(idat);st=w*bpp;rows=[];prev=bytearray(st);o=0
    for y in range(h):
        f=raw[o];l=bytearray(raw[o+1:o+1+st]);o+=1+st
        for x in range(st):
            a=l[x-bpp] if x>=bpp else 0;b=prev[x];c=prev[x-bpp] if x>=bpp else 0
            if f==1:l[x]=(l[x]+a)&255
            elif f==2:l[x]=(l[x]+b)&255
            elif f==3:l[x]=(l[x]+(a+b)//2)&255
            elif f==4:
                p=a+b-c;pa,pb,pc=abs(p-a),abs(p-b),abs(p-c)
                l[x]=(l[x]+(a if pa<=pb and pa<=pc else b if pb<=pc else c))&255
        rows.append(bytes(l[i] for i in range(st) if bpp==3 or i%4!=3));prev=l
    return w,h,rows
def wr(p,w,h,rows):
    ch=lambda t,b:struct.pack('>I',len(b))+t+b+struct.pack('>I',zlib.crc32(t+b))
    open(p,'wb').write(b'\x89PNG\r\n\x1a\n'+ch(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+ch(b'IDAT',zlib.compress(b''.join(b'\0'+r for r in rows),6))+ch(b'IEND',b''))
for t in ('dark','light'):
    w,h,a=rd(f'skill-{t}.png');_,_,b=rd(f'file-{t}.png');gap=b'\xff\xff\xff'*12
    wr(f'side-by-side-{t}.png',w*2+12,h,[x+gap+y for x,y in zip(a,b)])
