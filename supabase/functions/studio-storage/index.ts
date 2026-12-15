// Set STUDIO_TOKEN_SHA256 to the hex SHA-256 digest of Render's STUDIO_STORAGE_TOKEN.
Deno.serve(async req=>{
 const token=req.headers.get("x-studio-key")||""
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,"0")).join("")
 if(hash!==Deno.env.get("STUDIO_TOKEN_SHA256"))return new Response("Forbidden",{status:403})
 const name=new URL(req.url).searchParams.get("name")||""
 const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
 const base=Deno.env.get("SUPABASE_URL")+"/storage/v1/"
 const headers:Record<string,string>={apikey:key,Authorization:"Bearer "+key}
 if(!/^(index\.json|uploads\/[a-f0-9]{32}\/source\.html|builds\/[a-f0-9]{32}\/[\w.-]+\.(zip|html))$/.test(name))return new Response("Bad name",{status:400})
 const get=req.method==="GET"
 if(!get && req.method!=="POST")return new Response(null,{status:405})
 headers["Content-Type"]="application/octet-stream"
 if(req.headers.get("x-upsert")==="true")headers["x-upsert"]="true"
 const res=await fetch(base+"object/"+(get?"authenticated/":"")+"studio/"+name,{method:req.method,headers,body:get?undefined:req.body,redirect:"error"})
 return new Response(res.body,{status:res.status,headers:{"Cache-Control":"private, no-store","Content-Type":"application/octet-stream"}})
})
