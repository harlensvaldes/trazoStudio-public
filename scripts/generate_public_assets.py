from pathlib import Path
from PIL import Image,ImageDraw
from math import cos,sin,radians

ROOT=Path(__file__).resolve().parents[1]
# Original geometry. Artwork uses no photographs, stock icons, or input sprites.
SPECS=[
    ('A','hand-A.png',1254,1254,12.5,127.5,25.79,430,'#354759','#A9C6D9',False),
    ('B','hand-B.png',1254,1254,86.5,226.5,22.3,630,'#F1A13C','#FFE0A4',True),
    ('C','hand-C.png',1672,941,26.5,42.5,27.99,750,'#165C62','#41C0B5',False),
    ('D','drawing-hand.png',916,1717,84.5,82.5,37,500,'#DA8E24','#FCE4A7',True),
]
def sprite(spec):
    key,filename,w,h,x,y,angle,length,body,shine,hand=spec
    ss=2
    im=Image.new('RGBA',(w*ss,h*ss))
    d=ImageDraw.Draw(im)
    c,s=cos(radians(angle)),sin(radians(angle))
    def pts(q):return [((x+u*c-v*s)*ss,(y+u*s+v*c)*ss) for u,v in q]
    def poly(q,fill,outline='#202B36',stroke=5):
        d.polygon(pts(q),fill=fill)
        if outline:d.line(pts(q+[q[0]]),fill=outline,width=stroke*ss,joint='curve')
    L=length
    t=16 if key=='D' else 24
    # The tip remains the first non-transparent point along the pen axis.
    if hand:
        # Rounded graphic grip and sleeve, composed entirely from drawn polygons.
        poly([(L*.57,45),(L*.72,-65),(L*.9,-72),(L*1.03,-15),(L*1.46,65),(L*1.5,230),(L*1.15,270),(L*.8,185),(L*.5,105)],'#E9B18A',stroke=7)
        poly([(L*1.2,90),(L*1.53,125),(L*1.7,210),(L*1.43,295),(L*1.24,270),(L*1.05,190)],'#405878',stroke=7)
        poly([(L*.36,35),(L*.41,9),(L*.58,17),(L*.72,51),(L*.78,99),(L*.61,115),(L*.5,65)],'#F4C8A6',stroke=6)
    poly([(0,0),(L*.13,-t),(L*.13,t)],'#EAD3B2',stroke=3)
    poly([(L*.13,-t),(L*.93,-t),(L,-t*.7),(L,t*.7),(L*.93,t),(L*.13,t)],body,stroke=5)
    poly([(L*.17,-t*.62),(L*.88,-t*.62),(L*.91,-t*.12),(L*.17,-t*.12)],shine,None)
    poly([(0,0),(L*.04,-t*.31),(L*.04,t*.31)],'#202B36',None)
    if hand:poly([(L*.47,-t*.3),(L*.59,-t*.35),(L*.73,6),(L*.77,32),(L*.69,52),(L*.56,34),(L*.44,16)],'#F4C8A6',stroke=5)
    im=im.resize((w,h),Image.Resampling.LANCZOS)
    im.save(ROOT/'studio/static'/filename,optimize=True)
def demo():
    path=ROOT/'examples/public/cactus.png'
    path.parent.mkdir(parents=True,exist_ok=True)
    im=Image.new('RGB',(800,600),'white')
    d=ImageDraw.Draw(im)
    black='#000000'
    d.rounded_rectangle((318,142,484,420),radius=78,fill='#90C987',outline=black,width=12)
    d.rounded_rectangle((247,235,359,368),radius=52,fill='#90C987',outline=black,width=12)
    d.rounded_rectangle((443,198,554,345),radius=52,fill='#90C987',outline=black,width=12)
    d.rounded_rectangle((331,160,470,410),radius=68,fill='#90C987')
    d.line([(400,185),(400,394)],fill=black,width=7)
    d.line([(355,214),(378,245)],fill=black,width=7)
    d.line([(447,273),(425,304)],fill=black,width=7)
    d.polygon([(296,411),(503,411),(477,538),(324,538)],fill='#EAA06B',outline=black,width=12)
    d.rounded_rectangle((282,395,516,437),radius=9,fill='#F5B882',outline=black,width=12)
    im.save(path,optimize=True)
if __name__=='__main__':
    for spec in SPECS:sprite(spec)
    demo()
