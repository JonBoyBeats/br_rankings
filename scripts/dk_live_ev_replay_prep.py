"""The inputs of the Live page estimate's replay (scripts/dk_live_ev_replay.js): for every college slate with a late-swap
record in the sync repo (cbb/<group>/swap.json: the last standings files and entries file of the night), the slate as
locked, the lobby's payout tables, Gajewski's projections and what each entry was paid at the final standings (ties split).
Reads battle-royale-research (private) and the mirror; writes <out>/replay/<group>.json, not for commit.
  python3 scripts/dk_live_ev_replay_prep.py <battle-royale-research> <br-adp-mirror> <out dir>      (needs gh, for the sync repo)"""
import json,glob,os,subprocess,zipfile,io,csv,re,sys
import pandas as pd
BRR,M,OUT=sys.argv[1],sys.argv[2],sys.argv[3]; HERE=os.path.dirname(os.path.abspath(__file__)); os.makedirs(OUT+'/replay',exist_ok=True); os.chdir(OUT)
tree=[l.split() for l in subprocess.check_output(['gh','api','repos/JonBoyBeats/dk-sync/git/trees/main?recursive=1','--jq','.tree[] | "\\(.path) \\(.size)"']).decode().splitlines()]
dgs=[p.split('/')[1] for p,s in tree if p.startswith('cbb/') and p.endswith('swap.json') and s.isdigit() and int(s)>50000]
z=json.load(open(M+'/dk_cbb_field.json'))['z']
g=pd.read_csv(BRR+'/data/dk/cbb/sources/gajewski_table.csv'); g['dk_id']=g.dk_id.astype(str)
def get(path):
    out='sync/'+path
    if not os.path.exists(out) or os.path.getsize(out)<50:
        os.makedirs(os.path.dirname(out),exist_ok=True)
        open(out,'wb').write(subprocess.check_output(['gh','api','-H','Accept: application/vnd.github.raw','repos/JonBoyBeats/dk-sync/contents/'+path]))
    return json.load(open(out))
def finals(date):
    T={}
    for f in glob.glob(f'{BRR}/data/dk_contests/cbb/{date}/*_final.*'):
        cid=re.search(r'_(\d{6,})_final',f).group(1)
        t=zipfile.ZipFile(f).read(zipfile.ZipFile(f).namelist()[0]).decode('utf-8-sig') if f.endswith('zip') else open(f,encoding='utf-8-sig').read()
        d=pd.read_csv(io.StringIO(t),usecols=[0,1,2,4]).dropna(subset=['EntryId']); d['EntryId']=d.EntryId.astype('int64').astype(str); T[cid]=d
    return T
n=0
for dg in dgs:
    pf=glob.glob(f'{BRR}/data/dk/cbb/*_{dg}_proj.json')
    if not pf: print(dg,'no lock file'); continue
    slate=os.path.basename(pf[0])[:-10]; date=slate[:10]
    P=json.load(open(pf[0])); own=json.load(open(pf[0].replace('_proj','_own'))) if os.path.exists(pf[0].replace('_proj','_own')) else {}
    lob=json.load(open(pf[0].replace('_proj','_lobby'))) if os.path.exists(pf[0].replace('_proj','_lobby')) else {'contests':[]}
    sw=get(f'cbb/{dg}/swap.json')
    if not sw.get('stand') or not sw.get('ent'): print(dg,'no stand/ent'); continue
    cids={re.search(r'(\d{6,})',f['name']).group(1) for f in sw['stand'] if re.search(r'(\d{6,})',f['name'])}
    contests=[]
    for c in lob['contests']:
        if str(c['id']) in cids:
            pay=c.get('payouts')
            if not pay: continue
            pay=json.loads(pay) if isinstance(pay,str) else pay
            contests.append({'id':c['id'],'name':c['name'],'payouts':pay,'size':c.get('size'),'entry_fee':c.get('entry_fee')})
    F=finals(date); actual={}
    for c in contests:
        f2=f'{HERE}/../analysis/cbb/dk/standings/contest-standings-{c["id"]}.csv'
        if str(c['id']) not in F and os.path.exists(f2):
            d=pd.read_csv(f2,usecols=[0,1,2,4],encoding='utf-8-sig').dropna(subset=['EntryId']); d['EntryId']=d.EntryId.astype('int64').astype(str); F[str(c['id'])]=d
    for c in contests:
        d=F.get(str(c['id']))
        if d is None: continue
        table={}
        for a,b,p in c['payouts']:
            for q in range(int(a),int(b)+1): table[q]=p
        d=d.sort_values('Rank').reset_index(drop=True); d['pos']=range(1,len(d)+1); d['pay']=d.pos.map(lambda q:table.get(q,0.0)); d['pay']=d.groupby('Points').pay.transform('mean')   # ties split
        actual[str(c['id'])]=dict(zip(d.EntryId,d.pay.round(4)))
    gg=g[g.slate==slate]; gj=dict(zip(gg.dk_id,gg.src_fp.astype(float)))
    cards={i:{k:p.get(k) for k in ('name','team','game','roster','salary','game_start','event','espn','status','miss_dk','fp_dk','position')} for i,p in P.items()}
    json.dump({'dg':dg,'date':date,'players':cards,'own':own,'contests':contests,'stand':sw['stand'],'entText':sw['ent'],'at':max(f.get('at') or 0 for f in sw['stand']),'gj':gj,'z':z,'actual':actual,'haveFinal':sorted(actual)},open(f'replay/{dg}.json','w'))
    n+=1; print(dg,date,'contests',len(contests),'finals',len(actual),'gj',len(gj),'of',len(P),'stand at',pd.to_datetime(max(f.get('at') or 0 for f in sw['stand']),unit='ms'))
print(n,'nights')
