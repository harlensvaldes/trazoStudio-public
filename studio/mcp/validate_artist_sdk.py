"""Run a real stdio MCP artist workflow on a reviewed RC18 candidate; no image calls."""
import argparse
import asyncio
import datetime
import hashlib
import json
from pathlib import Path
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


def record(resolution):
    styles=resolution["styles"]
    # Document-only synthetic acceptance brief, never sent to any image provider.
    clauses={
        "user":"One friendly seedling sprouting from a small mound, cheerful educational whiteboard drawing.",
        "artistic-decisions":"The curved young stem leans toward a small sun; two distinct leaves, simple readable silhouette and upward movement.",
        "style":styles["illustration"]["guidance"],
        "variant":styles["illustration"]["variant_guidance"],
        "format":"Horizontal 16:9 composition; all essential parts visible within generous outer margins.",
        "ink":styles["ink"]["prompt_clause"],
        "surfaces":"Separate meaningful color regions with clear, continuous structural boundaries.",
        "eyes":"No eyes or face are depicted; natural young seedling.",
        "line-integrity":"Continuous opaque structural boundaries; no broken contours, hairlines or unnecessary texture.",
        "background":"Pure white background, no scenery or effects.",
        "restrictions":"No text, watermark, extra objects, textures, gradients or cropped extremities.",
        "artistic-quality":"A confident, clean illustration with coherent personality and distinct leaf shapes.",
        "master-detail":"Maintain readable plant anatomy and strong contours at actual display size.",
        "stroke-visibility":"All structural marks robust, opaque, visibly separate; avoid faint/dense/microscopic strokes.",
        "palette":"Opaque light green leaves, warm ochre mound and sunny yellow accent; all colors outside structural ink band.",
        "chromatic-separation":"No fill, shadow, highlight, background or effect can enter the effective black ink detection band.",
        "coloring-treatment":styles["coloring"]["guidance"],
    }
    # 'eyes' is explicitly inapplicable because eye_representation=none.
    active=[oid for oid in resolution["required_obligations"] if oid!="eyes"]
    items=[{"id":oid,"text":clauses[oid],"source_ids":[oid]} for oid in active]
    obligations=[{"id":oid,"text":clauses[oid],"source_locator":"resolved test brief and verified artist guidance",
                  "condition":True,"clause_ids":[oid],"disposition":"represented"} for oid in active]
    obligations.append({"id":"eyes","text":clauses["eyes"],"source_locator":"resolved eye representation",
                        "condition":False,"clause_ids":[],"disposition":"inapplicable","reason":"Natural plant; no facial features requested."})
    return {"user_requirements":"Document-only QA brief: one friendly seedling, Doodle basic, flat color, 16:9.",
            "artistic_decisions":{"subject":"one seedling","pose":"upright stem leaning toward sun","eye_representation":"none"},
            "clauses":items,"obligations":obligations,
            "semantic_review":{"status":"reviewed","notes":"QA brief, single plant, two leaves, no face, horizontal frame, flat colors and exact ink clause remain represented. This is documentary test testimony only."},
            "conflicts":[],"unverified_capabilities":["No generator selected or invoked; image quality and effective native mask unverified."]}


async def run(package, workspace):
    params=StdioServerParameters(command=str(package/"payload/runtime/python/python.exe"),args=["-I","-B",str(package/"mcp/adapter/server.py"),"--package",str(package),"--workspace",str(workspace),"--authorize-local-agent","--disable-media"])
    maxima={}
    calls=0
    async with stdio_client(params) as (read,write), ClientSession(read,write,read_timeout_seconds=datetime.timedelta(seconds=210)) as c:
        await c.initialize()
        async def call(tool,args=None,error=None):
            nonlocal calls
            result=await c.call_tool(tool,args or {})
            calls+=1
            d=json.loads(result.content[0].text)
            maxima[tool]=max(maxima.get(tool,0),len(result.content[0].text.encode()))
            assert result.isError==bool(error),(tool,d)
            if error: assert d["error"]["code"]==error,d
            return d
        names={tool.name for tool in (await c.list_tools()).tools}
        assert "trazo_artist" in names and len(names)==9,names
        st=await call("trazo_status")
        begin=await call("trazo_begin_contract")
        ctx=begin["context"]
        await call("trazo_artist",{"context":ctx,"action":"discover"},"CONTRACT_ACK_REQUIRED")
        await call("trazo_ack_contract",{"context":ctx,"contract_digest":begin["contract_digest"],"essential_digest":begin["essential_digest"]})
        async def artist(action,**fields):
            return await call("trazo_artist",{"context":ctx,"action":action,**fields})
        d=await artist("discover")
        assert d["artist_runtime_verified"] and not d["image_generation"] and not d["provider_access"],d
        assert "doodle" in {i["id"] for i in d["catalog"]["illustration"]}
        await call("trazo_artist",{"context":ctx,"action":"reference","reference":"../private.txt"},"ARTIST_UNKNOWN_REFERENCE")
        text=[];offset=0
        while offset is not None:
            page=await artist("reference",reference="artist-record",offset=offset)
            text.append(page["text"]);offset=page["next_offset"]
        assert hashlib.sha256("".join(text).encode()).hexdigest()==page["sha256"]
        result=await artist("resolve",parameters={"illustration":"doodle","variant":"basic","mode":"ilustracion-color","coloring":"color-plano","ink":"black","format_request":"16:9","eye_representation":"none"})
        handle=result["handle"];resolution=result.get("resolution")
        if resolution is None:
            output=[];offset=0
            while offset is not None:
                page=await artist("detail",handle=handle,section="resolution",offset=offset)
                output.append(page["text"]);offset=page["next_offset"]
            resolution=json.loads("".join(output))
        assert resolution["styles"]["ink"]["id"]=="black" and resolution["styles"]["coloring"]["id"]=="color-plano"
        await call('trazo_artist',{'context':ctx,'action':'check','handle':handle,'record':record(resolution)},'ARTIST_GUIDANCE_REQUIRED')
        for name in result['required_guidance']:
            offset=0
            while offset is not None:
                page=await artist('reference',reference=name,offset=offset)
                offset=page['next_offset']
        r=record(resolution)
        bad={**r,"obligations":r["obligations"][:-2]}
        assert not (await artist("check",handle=handle,record=bad))["ok"]
        for request,blocker in (('YouTube Shorts 16:9','resolver_conflict'),('MP4 1279x719','format_obligation_not_met')):
            blocked=await artist('resolve',parameters={'illustration':'doodle','format_request':request})
            assert blocked['format_blocker']==blocker,blocked
            await call('trazo_artist',{'context':ctx,'action':'check','handle':blocked['handle'],'record':r,'save_record':'must-not-exist-rc18.json'},'ARTIST_FORMAT_UNRESOLVED')
            assert not (workspace/'must-not-exist-rc18.json').exists()
            await call('trazo_artist',{'context':ctx,'action':'detail','handle':blocked['handle'],'section':'prompt'},'ARTIST_CHECK_REQUIRED')
            assert await artist('release',handle=blocked['handle'])=={'released':True}
        proof=await artist("check",handle=handle,record=r,save_record="rc18-artist-sdk-record.json")
        assert proof["ok"] and not proof["image_generated"] and not proof["generation_authorized"] and not proof["native_mask_verified"],proof
        saved=(workspace/"rc18-artist-sdk-record.json").read_bytes()
        assert hashlib.sha256(saved).hexdigest()==proof["record_sha256"]
        content=json.loads(saved)
        assert content["resolution"]==resolution
        assert hashlib.sha256(content["payload"]["prompt"].encode()).hexdigest()==proof["prompt_sha256"]
        assert not (await artist('check',handle=handle,record=bad))['ok']
        await call('trazo_artist',{'context':ctx,'action':'detail','handle':handle,'section':'prompt'},'ARTIST_CHECK_REQUIRED')
        assert await artist('release',handle=handle)=={'released':True}
        await call("trazo_artist",{"context":ctx,"action":"detail","handle":handle,"section":"prompt"},"ARTIST_HANDLE_REQUIRED")
        print(json.dumps({"result":"PASS","calls":calls,"max_text_bytes":maxima,"record_sha256":proof["record_sha256"],"manifest_sha256":d["manifest_sha256"],"generated_images":0,"native_mask_verified":False},indent=2))


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--package",type=Path,required=True)
    p.add_argument("--workspace",type=Path,required=True)
    a=p.parse_args()
    asyncio.run(run(a.package.resolve(),a.workspace.resolve()))
