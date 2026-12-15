(()=>{
  'use strict';
  let token='';
  function signIn(){
    return new Promise(resolve=>{
      const dialog=document.createElement('dialog');
      dialog.id='atlasIdentity';
      dialog.innerHTML='<form method="dialog"><h2>Identité serveur</h2><p>Jeton personnel ATLAS. Il reste en mémoire dans cet onglet.</p><input type="password" aria-label="Jeton ATLAS" autocomplete="off" required><div><button value="use">Utiliser</button> <button formnovalidate value="clear">Déconnecter</button> <button formnovalidate value="cancel">Annuler</button></div></form>';
      document.body.append(dialog);
      dialog.onclose=()=>{
        if(dialog.returnValue==='use')token=dialog.querySelector('input').value.trim();
        if(dialog.returnValue==='clear')token='';
        const ok=dialog.returnValue==='use'&&!!token;
        dialog.remove();resolve(ok);
      };
      dialog.showModal();
    });
  }
  window.atlasSignIn=signIn;
  window.atlasRequest=async(path,body,{signal}={})=>{
    const u=new URL(path,location.origin);
    if(u.origin!==location.origin||!['/api/atlas/plans','/api/atlas/shards','/api/atlas/market','/api/atlas/collab','/api/atlas/missions','/api/atlas/studies','/api/starnet/mandate'].includes(u.pathname))throw Error('Destination inconnue');
    if(!token&&!(await signIn()))throw Error('Connexion annulée');
    const response=await fetch(u,{signal,method:body?'POST':'GET',cache:'no-store',redirect:'error',credentials:'omit',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    if(response.status===401)token='';
    if(!response.headers.get('content-type')?.includes('application/json'))throw Error('Service non disponible sur cette instance');
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'Demande refusée');
    return result;
  };
})();
