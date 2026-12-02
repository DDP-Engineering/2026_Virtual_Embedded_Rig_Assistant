# Independent hand calculation of turn 1 (IEC 60909-0 impedance method, plain complex numbers).
import math, cmath
Un=400; U0=Un/math.sqrt(3); Sr=400e3; uk=0.04; Pk=3250; Sk=250e6; cmax=1.1; cmin=0.95
def zq(c, sk): z=c*Un**2/sk; x=z/math.sqrt(1.01); return complex(0.1*x,x)
ZT=uk*Un**2/Sr; RT=Pk*Un**2/Sr**2; XT=math.sqrt(ZT**2-RT**2); KT=0.95*cmax/(1+0.6*XT/(Un**2/Sr))
ZTK=complex(RT,XT)*KT
Zmax0=zq(1.1,Sk)+ZTK; Zmin0=zq(1.0,Sk)+ZTK; Zdip0=zq(1.0,Sk)+complex(RT,XT)
loop0=2*Zmin0+ZTK
print(f"KT {KT:.5f} ZT {RT:.5f}+j{XT:.5f}")
ik=lambda c,z: c*Un/(math.sqrt(3)*abs(z))
kap=lambda z: 1.02+0.98*math.exp(-3*z.real/z.imag)
print(f"MDB Ik3max {ik(cmax,Zmax0)/1e3:.3f} kA ip {kap(Zmax0)*math.sqrt(2)*ik(cmax,Zmax0)/1e3:.2f} kA Ik3min {ik(cmin,Zmin0)/1e3:.3f}")
# Faber NYY-J: R20, L mH/km
cab={1.5:(12.1,0.366),2.5:(7.41,0.34),4:(4.61,0.339),6:(3.08,0.321),10:(1.83,0.301),16:(1.15,0.285),25:(0.727,0.28)}
X=lambda s: 2*math.pi*50*cab[s][1]/1000
op=1+0.00393*50; sc=1+0.004*140
kth=math.sqrt((70-35)/(70-30))
def drop3(I,L,s,cos): sin=math.sqrt(1-cos*cos); return math.sqrt(3)*I*L/1000*(cab[s][0]*op*cos+X(s)*sin)/Un*100
def drop1(I,L,s,cos): sin=math.sqrt(1-cos*cos); return 2*I*L/1000*(cab[s][0]*op*cos+X(s)*sin)/U0*100
def zc(s,L,t=1): return complex(cab[s][0]*t*L/1000, X(s)*L/1000)
def zl(s,L): return 3*complex(2*cab[s][0]*sc*L/1000, 2*X(s)*L/1000)  # 3(ZL+ZPE), PE = phase section
I3=lambda P,Q: math.hypot(P,Q)/(math.sqrt(3)*Un)
comp=(7500/0.9, 7500/0.9*math.tan(math.acos(0.85))); heat=(10000,0.0); heat09=(10000,10000*math.tan(math.acos(0.9)))
pump=(18500/0.92, 18500/0.92*math.tan(math.acos(0.84))); light=(2500,2500*math.tan(math.acos(0.95)))
for name,h in (("heater pf1",heat),("heater pf0.9",heat09)):
  f1=(comp[0]+h[0],comp[1]+h[1]); I=I3(*f1); cos=f1[0]/math.hypot(*f1)
  print(f"--- {name}: F1 Ib {I:.2f} A cos {cos:.4f}; drop 6mm2 {drop3(I,60,6,cos):.3f} %, 10mm2 {drop3(I,60,10,cos):.3f} %")
  d10=drop3(I,60,10,cos)
  Ic=I3(*comp); print(f"compressor Ib {Ic:.2f} A drop end 1.5 {d10+drop3(Ic,20,1.5,0.85):.3f} %, 2.5 {d10+drop3(Ic,20,2.5,0.85):.3f} %")
  Ih=I3(*h); ch=h[0]/math.hypot(*h); print(f"heater Ib {Ih:.2f} A drop end 1.5 {d10+drop3(Ih,30,1.5,ch):.3f} %, 2.5 {d10+drop3(Ih,30,2.5,ch):.3f} %")
Ip=I3(*pump); print(f"pump Ib {Ip:.2f} A; Iz 6mm2 {43*kth:.2f} 4mm2 {34*kth:.2f}; drop 6 {drop3(Ip,90,6,0.84):.3f} % 10 {drop3(Ip,90,10,0.84):.3f} %")
Il=math.hypot(*light)/U0; print(f"light Ib {Il:.2f} A; drop 1.5 {drop1(Il,45,1.5,0.95):.3f} 2.5 {drop1(Il,45,2.5,0.95):.3f} 4 {drop1(Il,45,4,0.95):.3f} %")
# fault currents for the proposal F1 10, C11 1.5, C12 1.5, F2 6, F3 4
z_sdb_max=Zmax0+zc(10,60); print(f"SDB1 Ik3max {ik(cmax,z_sdb_max)/1e3:.3f} kA")
for name,up_min,up_loop,s,L in (("F2 end",Zmin0,loop0,6,90),("F3 end",Zmin0,loop0,4,45),("F1 end",Zmin0,loop0,10,60)):
  zmin=up_min+zc(s,L,sc); lp=up_loop+zl(s,L)
  print(f"{name}: Ik3min {ik(cmin,zmin)/1e3:.3f} kA Ik1min {math.sqrt(3)*cmin*Un/abs(lp)/1e3:.3f} kA")
zsmin=Zmin0+zc(10,60,sc); lsdb=loop0+zl(10,60)
for name,s,L in (("C11 end",1.5,20),("C12 end",1.5,30)):
  print(f"{name}: Ik3min {ik(cmin,zsmin+zc(s,L,sc))/1e3:.3f} kA Ik1min {math.sqrt(3)*cmin*Un/abs(lsdb+zl(s,L))/1e3:.3f} kA")
# start dips
def dip(Ist,z): return math.sqrt(3)*Ist*(z.real*0.35+z.imag*math.sqrt(1-0.35**2))/Un*100
Ist_c=7*I3(*comp); Ist_p=7*I3(*pump)
zc_t=Zdip0+zc(10,60,op)+zc(1.5,20,op); zp_t=Zdip0+zc(6,90,op)
print(f"dip compressor {dip(Ist_c,zc_t):.2f} % (board {dip(Ist_c,Zdip0+zc(10,60,op)):.2f}); pump {dip(Ist_p,zp_t):.2f} % (MDB {dip(Ist_p,Zdip0):.2f})")
print("--- model's re-estimates")
print(f"heater 2.5: Ik3min {ik(cmin,zsmin+zc(2.5,30,sc))/1e3:.3f} Ik1min {math.sqrt(3)*cmin*Un/abs(lsdb+zl(2.5,30))/1e3:.3f} kA; drop end {drop3(I3(*heat),30,2.5,1)+drop3(I3(comp[0]+heat[0],comp[1]+heat[1]),60,10,(comp[0]+heat[0])/math.hypot(comp[0]+heat[0],comp[1])):.3f} %")
print(f"pump 10: Ik3min {ik(cmin,Zmin0+zc(10,90,sc))/1e3:.3f} Ik1min {math.sqrt(3)*cmin*Un/abs(loop0+zl(10,90))/1e3:.3f} kA; dip {dip(Ist_p,Zdip0+zc(10,90,op)):.2f} %; Iz {59*kth:.1f}")
for s in (4,6,10):
  for name,L,up,lp in (("F2",90,None,loop0),):
    pass
# max lengths for C16 / C40
