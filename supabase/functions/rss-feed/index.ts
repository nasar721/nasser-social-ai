import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const MAX_BYTES = 1024 * 1024;
const MAX_ITEMS = 50;
const BLOCKED_HOSTS = new Set(["localhost", "localhost.localdomain", "metadata.google.internal"]);
const ALLOWED_ORIGINS = new Set(["https://nasser-social-ai.vercel.app","https://localhost","http://localhost","capacitor://localhost"]);
function isAllowedOrigin(origin:string):boolean {
 if(ALLOWED_ORIGINS.has(origin))return true;
 try {
  const u=new URL(origin);
  return u.protocol==="https:"&&u.hostname.endsWith(".vercel.app")&&u.hostname.startsWith("nasser-social-ai-");
 } catch { return false; }
}

function isPrivateV4(ip:string):boolean {
 const p=ip.split(".").map(Number); if(p.length!==4||p.some(n=>!Number.isInteger(n)||n<0||n>255))return true;
 const [a,b]=p;
 return a===0||a===10||a===127||a>=224||(a===100&&b>=64&&b<=127)||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&b<=2)||(a===192&&b===88&&p[2]===99)||(a===192&&b===168)||(a===198&&(b===18||b===19||b===51&&p[2]===100))||(a===203&&b===0&&p[2]===113);
}
function isPrivateV6(ip:string):boolean {
 const v=ip.toLowerCase().split("%")[0];
 return v==="::"||v==="::1"||v.startsWith("::ffff:")||v.startsWith("fc")||v.startsWith("fd")||v.startsWith("fe8")||v.startsWith("fe9")||v.startsWith("fea")||v.startsWith("feb")||v.startsWith("ff")||v.startsWith("2001:db8");
}
async function validateUrl(raw:string):Promise<URL>{
 const u=new URL(raw);
 if(u.protocol!=="https:"||u.username||u.password||u.port||BLOCKED_HOSTS.has(u.hostname.toLowerCase())||u.hostname.endsWith(".local")||u.hostname.endsWith(".internal"))throw new Error("invalid_feed_url");
 if(/^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname)||u.hostname.includes(":"))throw new Error("ip_literal_not_allowed");
 let addresses:string[]=[];
 try{addresses=[...(await Deno.resolveDns(u.hostname,"A").catch(()=>[])),...(await Deno.resolveDns(u.hostname,"AAAA").catch(()=>[]))];}catch{throw new Error("feed_dns_failed");}
 if(!addresses.length||addresses.some(ip=>ip.includes(":")?isPrivateV6(ip):isPrivateV4(ip)))throw new Error("feed_host_not_public");
 return u;
}
function decode(s:string):string{return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1").replace(/&#x([\da-f]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16))).replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/&nbsp;/gi," ").replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/&quot;/gi,'"').replace(/&apos;|&#39;/gi,"'").replace(/&amp;/gi,"&");}
function plain(s:string):string{return decode(s).replace(/<script\b[\s\S]*?<\/script>/gi," ").replace(/<style\b[\s\S]*?<\/style>/gi," ").replace(/<br\s*\/?>/gi,"\n").replace(/<\/(?:p|div|li|h[1-6])>/gi,"\n").replace(/<[^>]+>/g," ").replace(/[ \t]+/g," ").replace(/\n{3,}/g,"\n\n").trim().slice(0,5000);}
function tag(s:string,name:string):string{const re=new RegExp("<(?:[\\w.-]+:)?"+name+"\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?"+name+"\\s*>","i");return s.match(re)?.[1]||"";}
function atomLink(s:string):string{const m=s.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*>/i);return m?.[1]||"";}
function safeLink(raw:string,base:string):string{try{const u=new URL(raw,base);return u.protocol==="https:"?u.href:"";}catch{return "";}}
function parseFeed(xml:string,base:string){
 const isAtom=/<feed\b/i.test(xml);
 const chunks=isAtom?[...xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)].map(m=>m[1]):[...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map(m=>m[1]);
 const items=chunks.slice(0,MAX_ITEMS).map((entry,index)=>{
  const title=plain(tag(entry,"title"));
  const rawLink=isAtom?atomLink(entry):plain(tag(entry,"link"));
  const link=safeLink(rawLink,base);
  const summary=plain(tag(entry,isAtom?"summary":"description")||tag(entry,"content:encoded")||tag(entry,"content"));
  const date=plain(tag(entry,isAtom?"published":"pubDate")||tag(entry,"updated")||tag(entry,"dc:date"));
  const image=entry.match(/<img\b[^>]*src=["'](https:\/\/[^"']+)["']/i)?.[1];
  return {id:link||String(index),title,link,summary,publishedAt:date||null,imageUrl:image&&safeLink(image,base)||undefined};
 }).filter(x=>x.title&&x.link);
 return {title:plain(tag(xml,isAtom?"title":"title"))||new URL(base).hostname,items};
}
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin");
 const headers:Record<string,string>={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
 if(origin&&isAllowedOrigin(origin))headers["Access-Control-Allow-Origin"]=origin;
 if(origin&&!isAllowedOrigin(origin))return new Response(JSON.stringify({ok:false,error:"origin_not_allowed"}),{status:403,headers});
 if(req.method==="OPTIONS")return new Response("ok",{headers});
 if(req.method!=="POST")return new Response(JSON.stringify({ok:false,error:"method_not_allowed"}),{status:405,headers});
 try{
  const body=await req.json();if(typeof body?.feed_url!=="string"||body.feed_url.length>2048)throw new Error("invalid_feed_url");
  const url=await validateUrl(body.feed_url);
  let target=url;
  let response:Response|null=null;
  for(let redirect=0;redirect<=3;redirect++){
   response=await fetch(target.href,{method:"GET",redirect:"manual",headers:{Accept:"application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9"},signal:AbortSignal.timeout(12000)});
   if([301,302,303,307,308].includes(response.status)){
    const location=response.headers.get("location");
    if(!location||redirect===3)throw new Error("feed_redirect_limit");
    target=await validateUrl(new URL(location,target.href).href);
    continue;
   }
   break;
  }
  if(!response)throw new Error("rss_fetch_failed");
  if(!response.ok)throw new Error("feed_http_"+response.status);
  const type=response.headers.get("content-type")||"";if(!/xml|rss|atom|text\\/plain/i.test(type))throw new Error("unsupported_feed_content_type");
  const length=Number(response.headers.get("content-length")||0);if(length>MAX_BYTES)throw new Error("feed_too_large");
  const reader=response.body?.getReader();if(!reader)throw new Error("empty_feed_response");
  const chunks:Uint8Array[]=[];let total=0;
  while(true){const part=await reader.read();if(part.done)break;total+=part.value.byteLength;if(total>MAX_BYTES){await reader.cancel();throw new Error("feed_too_large");}chunks.push(part.value);}
  const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  const xml=new TextDecoder().decode(bytes);
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw new Error("unsafe_xml_declaration");
  if(!/<(?:rss|feed|rdf:RDF)\b/i.test(xml))throw new Error("invalid_feed_document");
  const parsed=parseFeed(xml,target.href);
  return new Response(JSON.stringify({ok:true,feedTitle:parsed.title,count:parsed.items.length,fetchedAt:new Date().toISOString(),items:parsed.items}),{headers});
 }catch(error){
  const message=error instanceof Error?error.message:"rss_fetch_failed";
  return new Response(JSON.stringify({ok:false,error:message}),{status:400,headers});
 }
});
