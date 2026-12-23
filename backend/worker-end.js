// Origins are restricted to the site itself and the companion Pages demo.
const publishedOrigin='https://jess-0411.github.io';
export default {
 async fetch(request,env) {
  const u=new URL(request.url);
  if(u.pathname==='/healthz')return Response.json({ok:true,storage:!!env.DB});
  if(u.pathname.startsWith('/api/')){
   const origin=request.headers.get('Origin');
   if(origin&&origin!==u.origin&&origin!==publishedOrigin)return new Response(null,{status:403});
   const cors={
    'Access-Control-Allow-Origin':origin||u.origin,'Vary':'Origin',
    'Access-Control-Allow-Headers':'Authorization, Content-Type, X-Demo-Profile, X-Template-Session',
    'Access-Control-Allow-Methods':'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Max-Age':'3600','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'
   };
   if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
   if(request.headers.has('X-Template-Session')){
    const headers=new Headers(request.headers);
    headers.set('Authorization','Bearer '+headers.get('X-Template-Session'));
    request=new Request(request,{headers});
   }
   const response=await api(request,env);
   return new Response(response.body,{status:response.status,headers:{...cors,'Content-Type':'application/json; charset=utf-8'}});
  }
  if(!['/','/index.html'].includes(u.pathname))return new Response(null,{status:404});
  return new Response(request.method==='HEAD'?null:pageHTML,{headers:{
   'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache',
   'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'
  }});
 }
};
