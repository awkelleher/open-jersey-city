"""Bake a representative Monday through Sunday from the MBTA static GTFS feed."""
import csv, datetime, io, json, math, sys, zipfile
from collections import defaultdict, Counter

feed = zipfile.ZipFile(sys.argv[1])
week = datetime.date.fromisoformat(sys.argv[2])
assert week.weekday() == 0
dates = [(week+datetime.timedelta(days=i)).strftime('%Y%m%d') for i in range(7)]
def rows(name):
    return csv.DictReader(io.TextIOWrapper(feed.open(name+'.txt'), encoding='utf-8-sig'))
def xy(r, prefix):
    return [round(math.radians(float(r[prefix+'lon'])+71.1405)*6378137*math.cos(math.radians(42.3245)),1),
            round(math.radians(float(r[prefix+'lat'])-42.3245)*6378137,1)]
def sec(t):
    h,m,s=map(int,t.split(':'))
    return h*3600+m*60+s
mask=defaultdict(int)
for r in rows('calendar'):
    for i,day in enumerate('monday tuesday wednesday thursday friday saturday sunday'.split()):
        if r['start_date']<=dates[i]<=r['end_date'] and r[day]=='1':
            mask[r['service_id']]|=1<<i
for r in rows('calendar_dates'):
    if r['date'] in dates:
        bit=1<<dates.index(r['date'])
        if r['exception_type']=='1': mask[r['service_id']]|=bit
        else: mask[r['service_id']]&=~bit
trips={r['trip_id']:r for r in rows('trips') if r['route_id'] in ('Green-C','Green-D','66') and mask[r['service_id']]}
stops={r['stop_id']:r for r in rows('stops') if r['municipality']=='Brookline'}
times=defaultdict(list)
for r in rows('stop_times'):
    if r['trip_id'] in trips and r['stop_id'] in stops:
        times[r['trip_id']].append((int(r['stop_sequence']),r['stop_id'],sec(r['arrival_time']),sec(r['departure_time'])))
patterns=defaultdict(list)
for k,t in times.items():
    t.sort()
    if len(t)>1:
        trip=trips[k]
        patterns[trip['route_id'],trip['direction_id'],tuple(a[1] for a in t)].append(k)
shapes=defaultdict(list)
needed={t['shape_id'] for t in trips.values()}
for r in rows('shapes'):
    if r['shape_id'] in needed: shapes[r['shape_id']].append((int(r['shape_pt_sequence']),xy(r,'shape_pt_')))
# Project the operational pattern onto the rendered OSM track, preferring the
# direction of travel where paired tracks have opposite digitization.
segments=[]
with open('public/data/transit.json') as f:
    for rail in json.load(f)['rails']:
        if rail['kind']!='light_rail': continue
        c=rail['c']
        for i in range(2,len(c),2):
            x,y=c[i-2:i]
            dx,dy=c[i]-x,c[i+1]-y
            length=math.hypot(dx,dy)
            if length>.1: segments.append((x,y,dx/length,dy/length,length))
def align(path,indices):
    aligned=[]
    lookup=[]
    for i,(x,y) in enumerate(path):
        lookup.append(len(aligned))
        if i==len(path)-1:break
        dx,dy=path[i+1][0]-x,path[i+1][1]-y
        length=math.hypot(dx,dy)
        if length<.1:continue
        n=math.ceil(length/9)
        for j in range(n+int(i==len(path)-2)):
            px,py=x+dx*j/n,y+dy*j/n
            best,point=21,[px,py]
            for ax,ay,u,v,m in segments:
                if abs(px-ax)>m+21 or abs(py-ay)>m+21:continue
                dot=(dx*u+dy*v)/length
                if abs(dot)<.75:continue
                d=min(m,max(0,(px-ax)*u+(py-ay)*v))
                qx,qy=ax+d*u,ay+d*v
                score=math.hypot(px-qx,py-qy)+(6 if dot<0 else 0)+10*(1-abs(dot))
                if score<best:
                    best=score
                    point=[round(qx,1),round(qy,1)]
            aligned.append(point)
    lookup[-1]=len(aligned)-1
    return aligned,[lookup[i] for i in indices]
out=[]
for route in ['Green-C','Green-D','66']:
    for direction in ['0','1']:
        key=max((k for k in patterns if k[:2]==(route,direction)),key=lambda k:len(patterns[k]))
        ids=patterns[key]
        shape=Counter(trips[k]['shape_id'] for k in ids).most_common(1)[0][0]
        path=[p for _,p in sorted(shapes[shape])]
        indices=[]
        for stop in key[2]:
            pos=xy(stops[stop],'stop_')
            indices.append(min(range(indices[-1]+1 if indices else 0,len(path)),key=lambda i:math.dist(pos,path[i])))
        profiles=[]
        runs=[]
        for k in ids:
            start=times[k][0][3]
            profile=[[a-start,b-start] for _,_,a,b in times[k]]
            if profile not in profiles: profiles.append(profile)
            runs.append([start,profiles.index(profile),mask[trips[k]['service_id']]])
        names=[stops[s]['stop_name'] for s in key[2]]
        print(route,direction,len(ids),names)
        assert all(any(run[2] & (1<<d) for run in runs) for d in range(7))
        path=path[indices[0]:indices[-1]+1]
        indices=[i-indices[0] for i in indices]
        if route!='66': path,indices=align(path,indices)
        out.append(dict(line=route,stops=names,indices=indices,path=path,profiles=profiles,runs=sorted(runs)))
with open('public/data/rides.json','w') as f:
    json.dump(dict(week=str(week),routes=out),f,separators=(',',':'))
