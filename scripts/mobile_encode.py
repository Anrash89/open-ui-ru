#!/usr/bin/env python3
"""Build mobile versions; source originals stay untouched. Run only on GitHub-hosted CI or a developer's own machine."""
import argparse, concurrent.futures, json, os, re, shutil, subprocess, sys, tempfile, time
from pathlib import Path
from urllib.parse import quote
SOURCE = "https://raw.githubusercontent.com/Anrash89/open-ui-ru/f7fe3a0ce8c5573434d35f4c2cd2aeca2ac7ea70/"
EXISTING = set(["motion-186","motion-183","shots-0888","shots-0838","shots-0793","shots-0774","shots-0732","shots-0701","shots-0636","shots-0492","shots-0470","shots-0453","shots-0406","shots-0381","shots-2202","shots-2201","shots-2084","shots-2057","shots-2050","shots-1928","shots-1868","shots-0377","shots-0299","shots-0271","shots-0236","shots-0027","shots-1593","shots-1537","shots-1447","shots-1415","shots-1336","shots-1325","shots-1289","shots-1256","shots-1224","shots-0153","shots-2200"])
TOTAL = 2711

def call(args):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)

def get(source, target):
    call(["curl","--fail","--location","--silent","--show-error","--retry","4","--retry-delay","2","--max-time","120",source,"-o",str(target)])

def rows():
    with tempfile.TemporaryDirectory() as tmp:
        target = Path(tmp)/"catalog.js"
        get(SOURCE+"design/catalog.js",target)
        data = next(x for x in target.read_text(encoding="utf-8").splitlines() if x.startswith("const catalog="))
    items=json.loads(data[len("const catalog="):].rstrip(";"))
    items=[x for x in items if x.get("v")]
    ids=set()
    for x in items:
        key=x["k"]+"-"+x["id"]
        if not re.fullmatch(r"[a-zA-Z0-9-]+",key) or key in ids or not x["v"].startswith("by-app/") or ".." in x["v"].split("/"):
            raise ValueError("Invalid catalog entry: "+key)
        ids.add(key)
    if len(items)!=TOTAL: raise ValueError(f"Expected {TOTAL}, got {len(items)}")
    if not EXISTING <= ids: raise ValueError("Existing preview does not match catalog")
    return items

def probe(path):
    meta=json.loads(call(["ffprobe","-v","error","-select_streams","v:0","-show_entries","stream=codec_name,width,height,avg_frame_rate,duration","-of","json",str(path)]).stdout)["streams"][0]
    n,d=map(int,meta["avg_frame_rate"].split("/"))
    if meta["codec_name"]!="h264" or max(meta["width"],meta["height"])>720 or not d or n/d>30.01 or path.stat().st_size<1000:
        raise ValueError(f"Invalid mobile video {path}: {meta}")
    return meta

def encode(item,out):
    key=item["k"]+"-"+item["id"]
    result=out/(key+".mp4")
    if result.exists():
        probe(result);return key
    with tempfile.TemporaryDirectory() as tmp:
        src=Path(tmp)/"source.mp4";temp=Path(tmp)/"mobile.mp4"
        url=SOURCE+"library/"+quote(item["v"],safe="/")
        get(url,src)
        call(["ffmpeg","-hide_banner","-loglevel","error","-nostdin","-y","-threads","2","-i",str(src),
              "-vf","fps=30,scale=w='min(720,iw)':h='min(720,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
              "-c:v","libx264","-preset","veryfast","-crf","29","-maxrate","240k","-bufsize","480k",
              "-pix_fmt","yuv420p","-an","-movflags","+faststart","-threads","2",str(temp)])
        meta=probe(temp)
        if "duration" in meta and abs(float(meta["duration"])-float(item["s"]))>0.6:
            raise ValueError(f"Duration mismatch: {key}")
        shutil.move(temp,result)
    return key

def shard(index,shards,out,workers):
    out.mkdir(parents=True,exist_ok=True)
    remaining=[x for x in rows() if x["k"]+"-"+x["id"] not in EXISTING]
    selected=remaining[index::shards]
    failures=[]
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        futures={pool.submit(encode,x,out):x for x in selected}
        for f in concurrent.futures.as_completed(futures):
            try: print("OK "+f.result(),flush=True)
            except Exception as e:
                x=futures[f];failures.append(x["k"]+"-"+x["id"]);print(f"ERROR {failures[-1]}: {e}",file=sys.stderr,flush=True)
    print(f"Shard {index}: {len(selected)-len(failures)}/{len(selected)}",flush=True)
    if failures: raise SystemExit("Failed: "+", ".join(failures))

def publish(site,incoming):
    items=rows();mobile=site/"mobile";mobile.mkdir(exist_ok=True)
    for p in incoming.glob("*.mp4"):
        if not re.fullmatch(r"[A-Za-z0-9-]+\.mp4",p.name): raise ValueError("Unexpected filename")
        shutil.copyfile(p,mobile/p.name)
    mapping={}
    total_bytes=0
    for x in items:
        name=x["k"]+"-"+x["id"]+".mp4"
        f=mobile/name
        if not f.is_file(): raise ValueError("Missing video: "+name)
        probe(f)
        mapping[x["v"]]="mobile/"+name
        total_bytes+=f.stat().st_size
    expected_unique=len({x["v"] for x in items})
    if len(mapping)!=expected_unique or total_bytes>850_000_000: raise ValueError(f"Count/size check failed: {len(mapping)}/{expected_unique}, {total_bytes}")
    g=site/"gallery.js";s=g.read_text(encoding="utf-8")
    new,count=re.subn(r"const mobileVideos=\{[^\n]+\};",lambda m:"const mobileVideos="+json.dumps(mapping,ensure_ascii=False,separators=(",",":"))+";",s,count=1)
    if count!=1: raise ValueError("Could not update gallery")
    g.write_text(new,encoding="utf-8")
    h=site/"index.html";s=h.read_text(encoding="utf-8")
    new,count=re.subn(r"gallery\.js\?v=\d+","gallery.js?v=5",s,count=1)
    if count!=1: raise ValueError("Could not update cache version")
    h.write_text(new,encoding="utf-8")
    (site/"mobile-index.json").write_text(json.dumps({"count":TOTAL,"unique_video_paths":len(mapping),"bytes":total_bytes,"source":SOURCE,"width_max":720,"fps":30,"videos":mapping},ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    print(f"Verified {TOTAL} catalog entries ({len(mapping)} unique recording paths), {total_bytes/1e6:.1f} MB",flush=True)

p=argparse.ArgumentParser()
subs=p.add_subparsers(dest="command",required=True)
a=subs.add_parser("encode");a.add_argument("--shard",type=int,required=True);a.add_argument("--shards",type=int,required=True);a.add_argument("--out",type=Path,required=True);a.add_argument("--workers",type=int,default=2)
b=subs.add_parser("publish");b.add_argument("--site",type=Path,required=True);b.add_argument("--incoming",type=Path,required=True)
c=subs.add_parser("smoke");c.add_argument("--out",type=Path,required=True)
if __name__=="__main__":
    args=p.parse_args()
    if args.command=="encode": shard(args.shard,args.shards,args.out,args.workers)
    elif args.command=="publish": publish(args.site,args.incoming)
    else:
        args.out.mkdir(parents=True,exist_ok=True)
        for x in rows():
            if x["k"]=="shots" and x["id"]=="0838": print(encode(x,args.out));break
