'use strict';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=(name,cls='')=>`<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const uid=()=>crypto.randomUUID();
const defaults=()=>({lists:[{id:uid(),name:'Want to go',places:[]},{id:uid(),name:'Everyday favorites',places:[]}],highlights:[],revision:0});
const validPoint=p=>p&&Number.isFinite(+p.lat)&&Number.isFinite(+p.lng)&&Math.abs(+p.lat)<=85&&Math.abs(+p.lng)<=180;
let state=defaults();try{const data=JSON.parse(localStorage.getItem('atlas-guest'));if(Array.isArray(data?.lists)&&Array.isArray(data?.highlights))state=data}catch{}
let view='layers',category='all',places=[],me=null,activeList=null,selected=null,routeData=null,fromPlace=null,toPlace=null,drawing=false,drawPoints=[],watchID=null,shareTimer=null,lastPosition=null,sharing=false,friendData=[],config={},placesError='',loadingPlaces=false,searchNonce=0;
const navigation=new GravitasHistory({view:'layers',list:null,place:null});
let restoringNavigation=false;
function rememberNavigation(){if(!restoringNavigation)navigation.visit({view,list:activeList,place:$('#map-detail').hidden?null:selected?.id??null})}
function restoreNavigation(visit){
 restoringNavigation=true;
 try{activeList=state.lists.some(l=>l.id===visit.list)?visit.list:null;setView(visit.view);$('#map-detail').hidden=true;const place=visit.place&&findPlace(visit.place);if(place)showPlace(place)}
 finally{restoringNavigation=false}
}
window.gravitasNavigate=direction=>{
 if($('#modal').open){if(direction==='back')closeModal();return true}
 const visit=direction==='forward'?navigation.forward():navigation.back();
 if(visit)restoreNavigation(visit);
 return direction==='forward'||visit!==null;
};
let layers={businesses:true,lists:true,routes:true,friends:false};
try{layers={...layers,...JSON.parse(localStorage.getItem('atlas-layers')||'{}')}}catch{}
const map=L.map('map',{zoomControl:false,attributionControl:true,minZoom:3,maxZoom:19}).setView([43.6515,-79.3915],15);
const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'}).addTo(map);
const groups={businesses:L.layerGroup().addTo(map),lists:L.layerGroup().addTo(map),routes:L.layerGroup().addTo(map),friends:L.layerGroup().addTo(map)};
const drawingGroup=L.layerGroup().addTo(map);let youMarker=null;
async function api(path,options={}){const response=await fetch(path,{...options,credentials:'same-origin',headers:{'Content-Type':'application/json','X-Gravitas-CSRF':'1',...options.headers}});if(response.status===204)return null;let body;try{body=await response.json()}catch{throw Error('The server is unavailable. Please try again.')};if(!response.ok){const e=Error(body.error||'Unable to complete request');e.status=response.status;throw e}return body}
let toastTimer;function toast(message){$('#toast').textContent=message;$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,4500)}
function setView(next,open=true){view=next;document.querySelectorAll('[data-view]').forEach(b=>{b.classList.toggle('active',b.dataset.view===view);b.setAttribute('aria-current',b.dataset.view===view?'page':'false')});if(open)$('#sidebar').classList.add('open');renderPanel();rememberNavigation()}
function closeMobile(){if(innerWidth<=760)$('#sidebar').classList.remove('open')}
function isSaved(p){return state.lists.some(l=>l.places.some(x=>x.id===p.id))}
function categoryIcon(p){return p.category==='cafe'?'coffee':p.category==='restaurant'?'food':p.category==='shop'?'bag':'pin'}
function savedPlaces(){const all=new Map();state.lists.forEach(l=>l.places.forEach(p=>all.set(p.id,p)));return [...all.values()]}
function filteredPlaces(){return places.filter(p=>category==='all'||p.category===category)}
function placeRow(p,remove=false){return `<div class="place-row" data-place="${esc(p.id)}" tabindex="0" role="button" aria-label="View ${esc(p.name)}"><div class="place-thumb ${esc(p.category)}">${icon(categoryIcon(p))}</div><div class="place-text"><div class="place-name">${esc(p.name)}</div><div class="place-meta">${esc(p.label||p.category||'Place')}${p.distance?' · '+p.distance:''}</div></div><button class="save-place ${isSaved(p)?'saved':''}" data-save="${esc(p.id)}" aria-label="${remove?'Remove':isSaved(p)?'Edit saved lists for':'Save'} ${esc(p.name)}">${icon(remove?'close':'bookmark')}</button></div>`}
function layerCard(id,title,subtitle,color,ico){
 return `<div class="layer-card"><div class="layer-row">
   <button class="layer-link" data-layer-view="${id}">
     <span class="layer-icon ${color}" aria-hidden="true">${icon(ico)}</span>
     <span class="layer-copy"><strong>${title}</strong><small>${subtitle}</small></span>
   </button>
   <button class="toggle ${layers[id]?'on':''}" role="switch" aria-checked="${layers[id]}" data-toggle="${id}" aria-label="Show ${title}"></button>
 </div></div>`;
}
function intro(eyebrow,title,desc){return `<p class="eyebrow">${eyebrow}</p><h1 class="panel-title">${title}</h1><p class="panel-description">${desc}</p>`}
function empty(ico,title,desc,button=''){return `<div class="empty-state">${icon(ico)}<h3>${title}</h3><p>${desc}</p>${button}</div>`}
function renderPanel(){const panel=$('#panel-content');let html='';
 if(view==='layers'){
  const pins=savedPlaces().length;
  html='<h1 class="panel-title">Map layers</h1>';
  html+=layerCard('lists','Your lists',`${state.lists.length} lists · ${pins} saved places`,'','bookmark');
  html+=layerCard('routes','Routes & streets',`${state.highlights.length} highlights${routeData?' · 1 route':''}`,'orange','route');
  html+=layerCard('friends','Friends',`${friendData.filter(f=>f.sharing).length} sharing`,'blue','friends');
  html+=layerCard('businesses','Nearby places',`${places.length} places`,'grey','pin');
 }else if(view==='explore'){
  html='<h1 class="panel-title">Explore</h1>';
  html+=`<button class="secondary full-width" data-action="refresh">${icon('search')} Search this area</button><div class="section-heading"><h2>${category==='all'?'Nearby places':category==='cafe'?'Coffee spots':category==='restaurant'?'Food & drink':'Shopping'}</h2><span class="count-badge">${filteredPlaces().length} places</span></div>`+nearbyHTML(80);
 }else if(view==='lists'){
  const list=state.lists.find(l=>l.id===activeList);
  if(list){html=`<button class="back-link" data-action="all-lists">${icon('arrow')} All lists</button>`+intro('Your own little collection',esc(list.name),`${list.places.length} places saved for another day. Or today.`);
   html+=`<div class="route-toolbar"><button class="secondary small" data-action="rename-list">${icon('pen')} Rename</button><button class="secondary small" data-action="delete-list">${icon('trash')} Delete</button></div>`;
   html+=list.places.length?list.places.map(p=>placeRow(p,true)).join(''):empty('bookmark','A good list starts somewhere.','Find a business on the map, tap its bookmark, and save it here.',`<button class="primary full-width" data-action="explore">Explore nearby ${icon('arrow')}</button>`);
  }else{html=intro('Good places, kept close','A list for<br><em>every little thing.</em>','Coffee worth a detour. Your everyday stops. That place a friend told you about.');
   html+=`<button class="primary full-width" data-action="new-list">${icon('plus')} Create a list</button><div class="section-heading"><h2>Your collections</h2><span class="count-badge">${state.lists.length}</span></div>`;
   html+=state.lists.map((l,i)=>`<div class="list-card"><button class="list-card-top" data-list="${esc(l.id)}" style="width:100%;text-align:left"><div class="list-icon list-color-${i%3}">${icon('bookmark')}</div><div class="place-text"><h3>${esc(l.name)}</h3><p>${l.places.length} saved places</p></div>${icon('arrow')}</button></div>`).join('');
  }
 }else if(view==='directions'){
  html=intro('Enjoy the getting there','Your paths.<br><em>Your pace.</em>','Plan a drive, highlight a street, or draw a path you want to remember.');
  html+=`<span class="point-label">${icon('car')} &nbsp; DRIVING DIRECTIONS</span><form id="route-form"><div class="route-fields"><label><span class="point-dot"></span><input id="route-from" class="field" placeholder="Start at map center" value="${esc(fromPlace?.name||'')}" aria-label="Starting point"></label><label><span class="point-dot destination"></span><input id="route-to" class="field" placeholder="Where are you heading?" value="${esc(toPlace?.name||'')}" required aria-label="Destination"></label></div><button class="primary full-width" type="submit">${icon('route')} Find a route</button></form><p class="route-note">Routes use OpenStreetMap road data. Live traffic and public transit schedules aren’t included.</p>`;
  if(routeData){html+=`<div class="route-result"><strong>${Math.max(1,Math.round(routeData.duration/60))} <small style="font-size:13px;letter-spacing:0">min</small></strong><span class="route-distance">${(routeData.distance/1000).toFixed(1)} km</span><p>Driving · ${esc(toPlace?.name||'Destination')}</p><div class="route-toolbar"><button class="secondary small" data-action="save-route">${icon('bookmark')} Save route</button><button class="secondary small" data-action="clear-route">Clear</button></div></div>`;
   html+=(routeData.legs?.[0]?.steps||[]).filter(s=>s.distance>10).slice(0,15).map(s=>`<div class="route-step">${icon('arrow')}<div>${esc(stepLabel(s))}</div><span>${s.distance>=1000?(s.distance/1000).toFixed(1)+' km':Math.round(s.distance)+' m'}</span></div>`).join('');}
  html+=`<div class="subtle-divider"></div><div class="section-heading"><h2>Make your mark</h2>${icon('pen')}</div><div class="route-toolbar"><button class="secondary" data-action="street">${icon('route')} Highlight street</button><button class="secondary" data-action="draw">${icon('pen')} Draw a path</button></div>`;
  html+=state.highlights.map(h=>`<div class="highlight-item"><span class="highlight-swatch"></span><button class="place-text" data-highlight="${esc(h.id)}" style="text-align:left">${esc(h.name)}</button><button data-delete-highlight="${esc(h.id)}" class="icon-button" aria-label="Delete ${esc(h.name)}">${icon('close')}</button></div>`).join('');
 }else if(view==='friends'){
  html=intro('A little closer, wherever','Your people.<br><em>On your map.</em>','Meet in the middle. Find a familiar face. Share where you are, when you choose.');
  if(!me){html+=empty('friends','Good company starts here.','Sign in with Gravitas to invite friends and share your location with people you trust.',`<button class="primary full-width" data-action="login">Sign in with Gravitas ${icon('arrow')}</button>`)}
  else{html+=`<button class="primary full-width" data-action="invite">${icon('plus')} Invite a friend</button><div class="sharing-card ${sharing?'live':''}"><strong>${sharing?'● You’re sharing your location':'Your location is just yours.'}</strong><p>${sharing?'Accepted friends can see your latest location while this app is open.':'Sharing is off by default. Turn it on for your accepted friends, and pause whenever you like.'}</p><button class="secondary full-width" data-action="share">${icon('locate')} ${sharing?'Pause sharing':'Share my location'}</button></div><div class="section-heading"><h2>Your friends</h2><span class="count-badge">${friendData.length}</span></div>`;
   html+=friendData.length?friendData.map(f=>`<div class="friend-card"><div class="friend-avatar">${esc(f.name.slice(0,1).toUpperCase())}</div><button class="place-text" style="text-align:left" data-friend="${esc(f.id)}"><div class="place-name">${esc(f.name)}</div><div class="place-meta">${f.sharing?'Sharing · '+Math.max(0,Math.floor((Date.now()/1000-f.updated)/60))+' min ago':'Location sharing is off'}</div></button><button class="icon-button" data-remove-friend="${esc(f.id)}" aria-label="Remove ${esc(f.name)}">${icon('close')}</button></div>`).join(''):empty('friends','Room for your people.','Send an invitation link to a friend. You’ll both decide when to share.');
  }
  html+=`<div class="privacy-note">${icon('info')}<span>Only accepted friends can see shared locations. Sharing pauses when Atlas is hidden, and locations expire within 2 minutes. No location history is kept.</span></div>`;
 }
 panel.innerHTML=html;
 if($('#route-form'))$('#route-form').addEventListener('submit',findRoute);
}
function nearbyHTML(limit){if(loadingPlaces)return '<p class="nearby-note"><span class="loading-dot">Finding what’s around you…</span></p>';if(placesError)return `<div class="error-message">${esc(placesError)}<button class="text-link" data-action="refresh" style="margin-top:8px">Try again ${icon('arrow')}</button></div>`;const list=filteredPlaces().slice(0,limit);return list.length?list.map(p=>placeRow(p)).join(''):'<p class="nearby-note">No places found here yet. Move the map and search this area to explore somewhere new.</p>'}
function stepLabel(s){const type=s.maneuver?.type||'continue',mod=s.maneuver?.modifier||'';return `${type==='depart'?'Start':type==='arrive'?'Arrive':type==='turn'?'Turn '+mod:type==='roundabout'?'Take the roundabout':type==='new name'?'Continue':type+' '+mod}${s.name?' on '+s.name:''}`}
const savedMarkers=new Map();
function renderMap(){savedMarkers.clear();for(const g of Object.values(groups))g.clearLayers();
 if(layers.businesses){const cells=new Map();filteredPlaces().filter(p=>!layers.lists||!isSaved(p)).slice(0,100).forEach(p=>{const pos=map.project([p.lat,p.lng],map.getZoom()),key=Math.floor(pos.x/52)+':'+Math.floor(pos.y/52);if(!cells.has(key))cells.set(key,[]);cells.get(key).push(p)});for(const points of cells.values()){if(points.length<3){points.forEach(p=>addPlaceMarker(p,groups.businesses,false));continue}const lat=points.reduce((n,p)=>n+p.lat,0)/points.length,lng=points.reduce((n,p)=>n+p.lng,0)/points.length;L.marker([lat,lng],{title:points.length+' nearby places',icon:L.divIcon({className:'',html:'<div class="place-cluster">'+points.length+'</div>',iconSize:[37,37],iconAnchor:[18,18]})}).addTo(groups.businesses).bindTooltip(points.length+' nearby places · zoom in').on('click',()=>map.fitBounds(points.map(p=>[p.lat,p.lng]),{padding:[55,65],maxZoom:Math.min(19,map.getZoom()+2)}))}}
 if(layers.lists)savedPlaces().forEach(p=>addPlaceMarker(p,groups.lists,true));
 if(layers.routes){state.highlights.forEach(h=>{if(!Array.isArray(h.lines))return;h.lines.forEach(line=>{if(!Array.isArray(line)||!line.every(p=>Array.isArray(p)&&p.length===2&&validPoint({lat:p[0],lng:p[1]})))return;L.polyline(line,{color:'#c88c55',weight:7,opacity:.7,lineCap:'round'}).addTo(groups.routes).bindTooltip(esc(h.name))})});
  if(routeData?.geometry){L.geoJSON(routeData.geometry,{style:{color:'#fff',weight:9,opacity:.95}}).addTo(groups.routes);L.geoJSON(routeData.geometry,{style:{color:'#6e62b9',weight:5,opacity:1}}).addTo(groups.routes);if(toPlace)L.circleMarker([toPlace.lat,toPlace.lng],{color:'#fff',weight:3,fillColor:'#6e62b9',fillOpacity:1,radius:8}).addTo(groups.routes)}
 }
 if(layers.friends)friendData.filter(f=>f.sharing&&validPoint(f)).forEach(f=>{L.marker([f.lat,f.lng],{icon:L.divIcon({className:'',html:`<div class="map-pin friend">${esc(f.name.slice(0,1).toUpperCase())}</div>`,iconSize:[41,41],iconAnchor:[20,20]})}).addTo(groups.friends).bindTooltip(esc(f.name));L.circle([f.lat,f.lng],{radius:Math.min(f.accuracy,1000),weight:1,color:'#6c94b2',fillOpacity:.08}).addTo(groups.friends)});
 const n=Object.values(layers).filter(Boolean).length;$('#active-layer-count').textContent=`${n} layers on`;$('#mobile-layer-count').textContent=n;
}
map.on('zoomend moveend',renderMap);
function addPlaceMarker(p,g,saved){if(!validPoint(p))return;const marker=L.marker([p.lat,p.lng],{title:p.name,icon:L.divIcon({className:'',html:`<div class="map-pin ${saved?'saved':esc(p.category)}">${icon(saved?'bookmark':categoryIcon(p))}</div>`,iconSize:[saved?39:35,saved?39:35],iconAnchor:[18,36]})});marker.addTo(g).bindTooltip(esc(p.name),{direction:'top',offset:[0,-31]}).on('click',()=>showPlace(p));if(saved)savedMarkers.set(p.id,marker)}
function findPlace(id){return places.find(p=>p.id===id)||savedPlaces().find(p=>p.id===id)||(selected?.id===id?selected:null)}
function showPlace(p){selected=p;$('#map-detail').innerHTML=`<button class="icon-button detail-close" data-action="close-detail" aria-label="Close place">${icon('close')}</button><div class="detail-category">${esc(p.label||p.category||'Place')}</div><h2 class="detail-title">${esc(p.name)}</h2>${p.address?`<div class="detail-address">${esc(p.address)}</div>`:''}<div class="detail-actions"><button class="primary" data-action="save-selected">${icon('bookmark')} ${isSaved(p)?'Manage saved lists':'Save to a list'}</button><button class="secondary" data-action="route-selected">${icon('route')} Directions</button></div>`;$('#map-detail').hidden=false;map.panTo([p.lat,p.lng]);closeMobile();rememberNavigation()}
let placeNonce=0;async function loadPlaces(){const nonce=++placeNonce;loadingPlaces=true;placesError='';renderPanel();const c=map.getCenter();try{const data=await api(`/api/places?lat=${c.lat.toFixed(3)}&lng=${c.lng.toFixed(3)}`);if(nonce!==placeNonce)return;const dedup=new Set();places=(data.elements||[]).map(el=>{const tags=el.tags||{},pos=el.center||el;const kind=tags.shop?'shop':tags.amenity==='cafe'?'cafe':['restaurant','bar','pub','fast_food'].includes(tags.amenity)?'restaurant':'other';const address=[tags['addr:housenumber'],tags['addr:street']].filter(Boolean).join(' ');return {id:`osm-${el.type}-${el.id}`,name:tags.name,lat:pos.lat,lng:pos.lon,category:kind,label:tags.shop?tags.shop.replaceAll('_',' '):(tags.amenity||'place').replaceAll('_',' '),address}}).filter(p=>p.name&&validPoint(p)&&!dedup.has(p.name+Math.round(p.lat*10000))&&dedup.add(p.name+Math.round(p.lat*10000))).sort((a,b)=>map.distance(c,[a.lat,a.lng])-map.distance(c,[b.lat,b.lng]));places.forEach(p=>{const d=map.distance(c,[p.lat,p.lng]);p.distance=d<1000?Math.round(d/10)*10+' m':(d/1000).toFixed(1)+' km'});}catch(e){if(nonce===placeNonce)placesError=e.message}finally{if(nonce===placeNonce){loadingPlaces=false;renderPanel();renderMap()}}}
let saveChain=Promise.resolve();function persist({quiet=false,snapshot=state}={}){if(!me){localStorage.setItem('atlas-guest',JSON.stringify(snapshot));return Promise.resolve()}
 $('#sync-status').textContent='Saving your map…';const payload=JSON.stringify({lists:snapshot.lists,highlights:snapshot.highlights});saveChain=saveChain.catch(()=>{}).then(async()=>{const data=await api('/api/state',{method:'PUT',body:JSON.stringify({...JSON.parse(payload),revision:state.revision})});state.revision=data.revision;$('#sync-status').textContent='Saved to Gravitas'}).catch(e=>{if(!quiet)toast(e.message);$('#sync-status').textContent='Changes haven’t synced';throw e});saveChain.catch(()=>{});return saveChain}
function persistRender(){persist().catch(()=>{});renderPanel();renderMap();if(selected&&!$('#map-detail').hidden)showPlace(selected)}
function showModal(body,actions=''){const modal=$('#modal');$('#modal-body').innerHTML=body;$('#modal-actions').innerHTML=actions;$('#modal-form').onsubmit=e=>e.preventDefault();modal.showModal();setTimeout(()=>$('#modal-body input')?.focus(),30)}
function closeModal(){const dialog=$('#modal');if(dialog.dataset.saving!=='true')dialog.close()}
function textModal(title,desc,label,initial,onSubmit){showModal(`<h2 class="modal-title">${title}</h2><p class="modal-copy">${desc}</p><label class="field-label" for="modal-input">${label}</label><input id="modal-input" class="field" value="${esc(initial)}" maxlength="80" required autocomplete="off">`,'<button type="button" class="secondary" id="modal-cancel">Cancel</button><button type="submit" class="primary">Save</button>');$('#modal-cancel').onclick=closeModal;$('#modal-form').onsubmit=e=>{e.preventDefault();const val=$('#modal-input').value.trim();if(val){onSubmit(val);closeModal()}}}
function newList(){textModal('A new little collection.','Give your places a home. You can add businesses from anywhere on the map.','List name','',name=>{const l={id:uid(),name,places:[]};state.lists.push(l);activeList=l.id;persistRender();setView('lists')})}
function savePlace(place){
 const options=state.lists.map(list=>{
  const saved=list.places.some(item=>item.id===place.id);
  return `<button type="button" class="modal-list-option" data-save-list="${esc(list.id)}" aria-pressed="${saved}">
   ${icon('bookmark')}<span>${esc(list.name)}</span><span class="membership-icon" aria-hidden="true">${icon(saved?'check':'plus')}</span>
  </button>`;
 }).join('');
 showModal(
  `<h2 class="modal-title">Save ${esc(place.name)}</h2>${options}<p id="save-feedback" role="status" class="save-feedback"></p>`,
  '<button type="button" id="save-new-list" class="secondary">New list</button><button type="button" id="save-done" class="primary">Done</button>',
 );
 const dialog=$('#modal');
 const buttons=[...dialog.querySelectorAll('[data-save-list]')];
 const feedback=$('#save-feedback');
 let writing=false;
 const blockClose=event=>{if(writing)event.preventDefault()};
 dialog.addEventListener('cancel',blockClose);
 dialog.addEventListener('close',()=>dialog.removeEventListener('cancel',blockClose),{once:true});
 dialog.dataset.saving='false';
 $('#save-done').onclick=closeModal;
 $('#save-new-list').onclick=()=>{if(writing)return;closeModal();newList()};
 let confirmedAdd=false;
 dialog.addEventListener('close',()=>{
  if(!confirmedAdd || !isSaved(place))return;
  const pin=savedMarkers.get(place.id)?.getElement()?.querySelector('.map-pin');
  pin?.classList.add('pin-settled');
 },{once:true});
 for(const button of buttons)button.onclick=async()=>{
  if(writing)return;
  const lists=state.lists;
  const list=lists.find(item=>item.id===button.dataset.saveList);
  if(!list)return;
  const original=list.places;
  const add=!original.some(item=>item.id===place.id);
  writing=true;
  dialog.dataset.saving='true';
  dialog.querySelectorAll('button').forEach(control=>control.setAttribute('aria-disabled','true'));
  button.dataset.pending='true';
  feedback.textContent='Saving…';
  const places=add?[...original,{...place}]:original.filter(item=>item.id!==place.id);
  const snapshot={...state,lists:lists.map(item=>item===list?{...item,places}:item)};
  try{
   await persist({quiet:true,snapshot});
   if(state.lists!==lists){
    feedback.textContent='The active account changed. Reopen this place to change its lists.';
    return;
   }
   list.places=places;
   button.setAttribute('aria-pressed',String(add));
   button.querySelector('.membership-icon').innerHTML=icon(add?'check':'plus');
   feedback.textContent=add?`Saved to ${list.name}`:`Removed from ${list.name}`;
   confirmedAdd=add||confirmedAdd;
   renderPanel();
   renderMap();
   const trigger=$('[data-action="save-selected"]');
   if(selected?.id===place.id && trigger){
    trigger.lastChild.textContent=isSaved(place)?' Manage saved lists':' Save to a list';
   }
  }catch(error){
   feedback.textContent=error.message||'Couldn’t save this change. Try again.';
   renderPanel();
   renderMap();
  }finally{
   writing=false;
   delete dialog.dataset.saving;
   delete button.dataset.pending;
   dialog.querySelectorAll('button').forEach(control=>control.removeAttribute('aria-disabled'));
  }
 };
}
async function search(q){const c=map.getCenter();return api(`/api/search?q=${encodeURIComponent(q)}&lat=${c.lat}&lng=${c.lng}`)}
function searchPlace(p){return{id:`osm-${p.osm_type}-${p.osm_id}`,name:p.name||p.display_name.split(',')[0],lat:+p.lat,lng:+p.lon,category:(p.category||p.class)==='shop'?'shop':p.type==='cafe'?'cafe':(p.category||p.class)==='amenity'?'restaurant':'other',label:(p.type||'place').replaceAll('_',' '),address:p.display_name}}
$('#search-form').addEventListener('submit',async e=>{e.preventDefault();const q=$('#search-input').value.trim();if(q.length<2)return;const nonce=++searchNonce;$('#search-results').hidden=false;$('#search-results').innerHTML='<div class="search-message loading-dot">Looking for your next stop…</div>';try{const results=await search(q);if(nonce!==searchNonce)return;$('#search-results').innerHTML=results.length?results.map((p,i)=>`<button class="search-result" data-result="${i}">${icon('pin')}<span><strong>${esc(p.name||p.display_name.split(',')[0])}</strong><small>${esc(p.display_name)}</small></span></button>`).join(''):'<div class="search-message">No places found. Try a nearby street or city.</div>';$('#search-results').querySelectorAll('[data-result]').forEach(b=>b.onclick=()=>{const p=searchPlace(results[+b.dataset.result]);$('#search-results').hidden=true;map.setView([p.lat,p.lng],16);showPlace(p);$('#city-button').firstChild.textContent=p.name+' ';loadPlaces()})}catch(err){$('#search-results').innerHTML=`<div class="search-message">${esc(err.message)}</div>`}});
async function resolveRouteInput(value,fallback){if(!value)return fallback;if(fallback?.name===value)return fallback;const result=await search(value);if(!result.length)throw Error('No place found for “'+value+'”. Try a full address.');return searchPlace(result[0])}
async function findRoute(e){e.preventDefault();const btn=$('#route-form button[type=submit]');btn.disabled=true;btn.textContent='Finding your way…';const start=$('#route-from').value.trim(),dest=$('#route-to').value.trim();try{const c=map.getCenter();fromPlace=await resolveRouteInput(start,fromPlace||{name:'Map center',lat:c.lat,lng:c.lng});if(start&&(!toPlace||dest!==toPlace.name))await new Promise(r=>setTimeout(r,1100));toPlace=await resolveRouteInput(dest,toPlace);const response=await api(`/api/route?lat=${fromPlace.lat}&lng=${fromPlace.lng}&toLat=${toPlace.lat}&toLng=${toPlace.lng}`);if(response.code!=='Ok'||!response.routes?.length)throw Error('No driving route connects those places.');routeData=response.routes[0];layers.routes=true;$('#map-detail').hidden=true;renderMap();renderPanel();map.fitBounds(L.geoJSON(routeData.geometry).getBounds(),{padding:[55,80]});closeMobile();toast('Your route is ready.')}catch(err){toast(err.message);renderPanel()}}
function startDrawing(){drawing=true;drawPoints=[];drawingGroup.clearLayers();$('#drawing-bar').hidden=false;$('#map-detail').hidden=true;map.getContainer().style.cursor='crosshair';closeMobile();toast('Tap along the map to draw your path.')}
function cancelDrawing(){drawing=false;drawPoints=[];drawingGroup.clearLayers();$('#drawing-bar').hidden=true;map.getContainer().style.cursor=''}
map.on('click',e=>{if(!drawing){$('#search-results').hidden=true;return}drawPoints.push([e.latlng.lat,e.latlng.lng]);drawingGroup.clearLayers();L.polyline(drawPoints,{color:'#c88c55',weight:6,dashArray:'6,7'}).addTo(drawingGroup);drawPoints.forEach(p=>L.circleMarker(p,{radius:4,color:'#fff',weight:2,fillColor:'#c88c55',fillOpacity:1}).addTo(drawingGroup))});
$('#finish-drawing').onclick=()=>{if(drawPoints.length<2){toast('Add at least two points to your path.');return}const line=[...drawPoints];textModal('A path to remember.','This saves your hand-drawn highlight. It is not a navigable route.','Highlight name','My favorite path',name=>{state.highlights.push({id:uid(),name,lines:[line]});cancelDrawing();layers.routes=true;persistRender()})};$('#cancel-drawing').onclick=cancelDrawing;
function highlightStreet(){textModal('Give a street its moment.','Enter the exact street name near the map center. Atlas finds its OpenStreetMap geometry within 5 km.','Street name','',async name=>{toast('Finding '+name+'…');const c=map.getCenter();try{const data=await api(`/api/streets?lat=${c.lat}&lng=${c.lng}&name=${encodeURIComponent(name)}`);const lines=(data.elements||[]).filter(x=>x.geometry?.length>1).map(x=>x.geometry.map(p=>[p.lat,p.lon]));if(!lines.length)throw Error('Street not found nearby. Try its full name or move the map.');state.highlights.push({id:uid(),name,lines});layers.routes=true;persistRender();map.fitBounds(L.latLngBounds(lines.flat()),{padding:[50,70]});closeMobile();toast('Street highlighted.')}catch(e){toast(e.message)}})}
function locate(){if(!navigator.geolocation){toast('Location isn’t available on this device.');return}toast('Finding your location…');navigator.geolocation.getCurrentPosition(p=>{const latlng=[p.coords.latitude,p.coords.longitude];map.setView(latlng,16);if(youMarker)map.removeLayer(youMarker);youMarker=L.circleMarker(latlng,{color:'#fff',weight:3,fillColor:'#5088bb',fillOpacity:1,radius:8}).addTo(map);loadPlaces();$('#city-button').firstChild.textContent='Near you ';},()=>toast('Location access is unavailable. You can still search any address.'),{enableHighAccuracy:true,timeout:15000,maximumAge:30000})}
function login(){const next=location.hash.startsWith('#invite=')?'/?acceptInvite=1':'/';location.assign('/auth/gravitas/start?next='+encodeURIComponent(next))}
async function refreshFriends(){if(!me)return;try{friendData=await api('/api/friends');renderMap();if(view==='friends'||view==='layers')renderPanel()}catch(e){if(e.status===401){await stopSharing();me=null;friendData=[];navigation.reset({view:'layers',list:null,place:null});renderMap();renderPanel()}else if(view==='friends')toast(e.message)}}
async function publishPosition(){if(!sharing||!lastPosition)return;try{await api('/api/location',{method:'PUT',body:JSON.stringify(lastPosition)})}catch(e){await stopSharing();toast('Sharing paused: '+e.message)}}
async function startSharing(){if(!me){login();return}if(!navigator.geolocation){toast('Geolocation is unavailable.');return}
 showModal('<p class="eyebrow">YOU’RE IN CONTROL</p><h2 class="modal-title">Share where you are?</h2><p class="modal-copy">Your accepted friends will see your latest location while Atlas is open. Sharing pauses when you switch apps, and your last location expires within 2 minutes. Atlas keeps no location history.</p>','<button type="button" id="share-no" class="secondary">Keep it private</button><button type="button" id="share-yes" class="primary">Share location</button>');$('#share-no').onclick=closeModal;$('#share-yes').onclick=()=>{closeModal();sharing=true;layers.friends=true;renderPanel();watchID=navigator.geolocation.watchPosition(p=>{lastPosition={lat:p.coords.latitude,lng:p.coords.longitude,accuracy:p.coords.accuracy};publishPosition();},async()=>{await stopSharing();toast('Sharing paused. Enable location access to share.');},{enableHighAccuracy:true,timeout:20000,maximumAge:10000});shareTimer=setInterval(publishPosition,30000);renderMap()}}
async function stopSharing(){sharing=false;if(watchID!==null)navigator.geolocation.clearWatch(watchID);watchID=null;clearInterval(shareTimer);shareTimer=null;lastPosition=null;if(me)try{await api('/api/location',{method:'DELETE'})}catch{};renderPanel()}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&sharing)stopSharing();if(!document.hidden)refreshFriends()});
addEventListener('pagehide',()=>{if(sharing)fetch('/api/location',{method:'DELETE',headers:{'X-Gravitas-CSRF':'1'},keepalive:true}).catch(()=>{})});
async function inviteFriend(){try{const result=await api('/api/invites',{method:'POST',body:'{}'});showModal('<h2 class="modal-title">Good maps need good company.</h2><p class="modal-copy">Send this single-use invitation to a friend. It expires in 24 hours. Accepting connects you both; location sharing stays off until each of you chooses to turn it on.</p><label for="invite-link" class="field-label">Invitation link</label><input class="field" id="invite-link" readonly value="'+esc(result.url)+'">','<button type="button" class="secondary" id="invite-done">Done</button><button type="button" class="primary" id="invite-copy">Copy link</button>');$('#invite-done').onclick=closeModal;$('#invite-copy').onclick=async()=>{try{await navigator.clipboard.writeText(result.url);toast('Invitation copied. Send it to your friend.')}catch{$('#invite-link').select();toast('Select and copy the invitation link.')}}}catch(e){toast(e.message)}}
async function acceptPendingInvite(){const t=sessionStorage.getItem('atlas-invite');if(!t)return;setView('friends');showModal('<h2 class="modal-title">A familiar face on your map.</h2><p class="modal-copy">Accept this invitation to connect as friends. You’ll each choose whether to share your location. Sharing starts off.</p>',`<button type="button" id="invite-decline" class="secondary">Decline</button><button type="button" id="invite-accept" class="primary">${me?'Accept invitation':'Sign in to accept'}</button>`);$('#invite-decline').onclick=()=>{sessionStorage.removeItem('atlas-invite');closeModal()};$('#invite-accept').onclick=async()=>{if(!me){login();return}try{await api('/api/invites/accept',{method:'POST',body:JSON.stringify({token:t})});sessionStorage.removeItem('atlas-invite');closeModal();toast('You’re connected. Say hello!');refreshFriends()}catch(e){toast(e.message)}}}
const versionBadge = $('.footer-version');
const installed = navigator.userAgent.match(/\bAtlas\/(\d+\.\d+\.\d+)(?: Release\/(\d{4}-\d{2}-\d{2}))?/);
const appVersion = installed ? installed[1] : versionBadge.dataset.version;
const releaseDate = installed ? installed[2] : versionBadge.dataset.released;
const versionLabel = /^\d+\.\d+\.\d+$/.test(appVersion) ? appVersion : 'Development build';
const dateLabel = /^\d{4}-\d{2}-\d{2}$/.test(releaseDate) ? 'Released ' + releaseDate : 'Release date unavailable';
versionBadge.textContent = versionLabel === appVersion ? 'v' + appVersion : '';

function showAbout(){showModal(`<p class="eyebrow">A LITTLE MORE LOCAL</p><h2 class="modal-title">Your world, in layers.</h2><p class="modal-copy">Atlas brings your places, paths and people together. Business data comes from OpenStreetMap contributors and may be incomplete. Driving directions use the public OSRM service.</p><div class="install-note">Use Atlas on Android with its signed app from Private Store, or choose “Add to Home screen” from your browser menu. Maps and search need a connection.</div><h3>Version</h3><p class="modal-copy">${esc(versionLabel)} · ${esc(dateLabel)}</p><div class="about-links"><a href="https://apps.gravitas.cool/apps/atlas" target="_blank" rel="noopener">Get Atlas for Android ↗</a><a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Report a map issue ↗</a><a href="https://github.com/jeethsuresh/atlas" target="_blank" rel="noopener">Source, help & contact ↗</a></div>`, '<button type="button" class="primary" id="about-done">Keep exploring</button>');$('#about-done').onclick=closeModal}
function account(){if(!me){showModal('<p class="eyebrow">YOUR GRAVITAS ACCOUNT</p><h2 class="modal-title">Take your map with you.</h2><p class="modal-copy">Sign in to sync your lists and highlights across web and Android, connect with friends, and choose when to share your location. You can explore and save places on this device without an account.</p>','<button type="button" class="secondary" id="account-later">Maybe later</button><button type="button" class="primary" id="account-login">Sign in with Gravitas</button>');$('#account-later').onclick=closeModal;$('#account-login').onclick=login;return}
 showModal('<h2 class="modal-title">Hello, '+esc(me.name)+'.</h2><p class="modal-copy">Your lists and highlights sync with your Gravitas account. Location sharing is '+(sharing?'on':'off')+'.</p>','<button type="button" class="secondary" id="account-logout">Sign out of Atlas</button><button type="button" class="primary" id="account-done">Done</button>');$('#account-done').onclick=closeModal;$('#account-logout').onclick=async()=>{await stopSharing();try{await api('/auth/logout',{method:'POST'});location.reload()}catch(e){toast(e.message)}}}
const actions={explore:()=>setView('explore'),refresh:()=>{setView('explore');loadPlaces()},'all-lists':()=>{activeList=null;renderPanel();rememberNavigation()},'new-list':newList,'rename-list':()=>{const l=state.lists.find(x=>x.id===activeList);textModal('A fresh name.','Make this list feel a little more like you.','List name',l.name,n=>{l.name=n;persistRender()})},'delete-list':()=>{const l=state.lists.find(x=>x.id===activeList);showModal('<h2 class="modal-title">Delete '+esc(l.name)+'?</h2><p class="modal-copy">This removes the list and its pins from your map. Places saved in other lists stay there.</p>','<button type="button" class="secondary" id="delete-cancel">Keep list</button><button type="button" class="primary" id="delete-confirm">Delete list</button>');$('#delete-cancel').onclick=closeModal;$('#delete-confirm').onclick=()=>{state.lists=state.lists.filter(x=>x.id!==activeList);activeList=null;closeModal();persistRender()}},'close-detail':()=>{$('#map-detail').hidden=true;rememberNavigation()},'save-selected':()=>savePlace(selected),'route-selected':()=>{toPlace=selected;$('#map-detail').hidden=true;setView('directions')},'save-route':()=>textModal('Keep this way there.','Save the route as a highlight on your routes layer.','Route name',toPlace?.name||'My route',name=>{state.highlights.push({id:uid(),name,lines:[routeData.geometry.coordinates.map(p=>[p[1],p[0]])]});persistRender();toast('Route saved to your highlights.')}),'clear-route':()=>{routeData=null;renderMap();renderPanel()},street:highlightStreet,draw:startDrawing,login,invite:inviteFriend,share:()=>sharing?stopSharing():startSharing()};
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b){const row=e.target.closest('[data-place]');if(row)showPlace(findPlace(row.dataset.place));return}
 if(b.dataset.view)setView(b.dataset.view);
 if(b.dataset.action)actions[b.dataset.action]?.();
 if(b.dataset.toggle){layers[b.dataset.toggle]=!layers[b.dataset.toggle];localStorage.setItem('atlas-layers',JSON.stringify(layers));renderPanel();renderMap()}
 if(b.dataset.layerView)setView(b.dataset.layerView==='routes'?'directions':b.dataset.layerView==='businesses'?'explore':b.dataset.layerView);
 if(b.dataset.save){e.stopPropagation();const p=findPlace(b.dataset.save);if(!p)return;if(view==='lists'&&activeList){const l=state.lists.find(x=>x.id===activeList);l.places=l.places.filter(x=>x.id!==p.id);persistRender()}else savePlace(p)}
 if(b.dataset.list){activeList=b.dataset.list;setView('lists');const l=state.lists.find(x=>x.id===activeList);if(l.places.length)map.fitBounds(l.places.map(p=>[p.lat,p.lng]),{padding:[50,65],maxZoom:16})}
 if(b.dataset.category){category=b.dataset.category;document.querySelectorAll('[data-category]').forEach(x=>x.classList.toggle('active',x.dataset.category===category));setView('explore',false);renderMap()}
 if(b.dataset.deleteHighlight){state.highlights=state.highlights.filter(h=>h.id!==b.dataset.deleteHighlight);persistRender()}
 if(b.dataset.highlight){const h=state.highlights.find(h=>h.id===b.dataset.highlight);if(h?.lines?.length){layers.routes=true;renderMap();map.fitBounds(L.latLngBounds(h.lines.flat()),{padding:[50,60]});closeMobile()}}
 if(b.dataset.friend){const f=friendData.find(f=>f.id===b.dataset.friend);if(f?.sharing){layers.friends=true;renderMap();map.setView([f.lat,f.lng],16);closeMobile()}else toast('Your friend isn’t sharing a location right now.')}
 if(b.dataset.removeFriend){const f=friendData.find(f=>f.id===b.dataset.removeFriend);showModal('<h2 class="modal-title">Remove '+esc(f.name)+'?</h2><p class="modal-copy">You’ll both stop seeing each other’s shared locations. Connect again with a new invitation.</p>','<button type="button" class="secondary" id="friend-cancel">Keep friend</button><button type="button" class="primary" id="friend-remove">Remove friend</button>');$('#friend-cancel').onclick=closeModal;$('#friend-remove').onclick=async()=>{try{await api('/api/friends/'+encodeURIComponent(f.id),{method:'DELETE'});closeModal();refreshFriends()}catch(err){toast(err.message)}}}
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#modal').open){$('#search-results').hidden=true;$('#map-detail').hidden=true;if(drawing)cancelDrawing()}if((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-place]')){e.preventDefault();showPlace(findPlace(e.target.dataset.place))}});
$('#panel-close').onclick=()=>$('#sidebar').classList.remove('open');$('#mobile-panel-button').onclick=()=>{$('#sidebar').classList.add('open');if(view==='explore')setView('layers')};$('#fit-button').onclick=()=>setView('layers');$('#locate-button').onclick=locate;$('#zoom-in').onclick=()=>map.zoomIn();$('#zoom-out').onclick=()=>map.zoomOut();$('#search-area').onclick=loadPlaces;$('#about-button').onclick=showAbout;$('#mobile-about-button').onclick=showAbout;$('#account-button').onclick=account;$('#modal-close').onclick=closeModal;$('#city-button').onclick=()=>{$('#search-input').focus();$('#search-input').placeholder='Find a city or neighborhood…'};
$('#modal').addEventListener('click',e=>{if(e.target===$('#modal')){const r=$('#modal').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeModal()}});
async function init(){if(location.hash.startsWith('#invite=')){sessionStorage.setItem('atlas-invite',location.hash.slice(8));history.replaceState(null,'','/')}renderPanel();renderMap();loadPlaces();try{config=await api('/api/config');if(config.tileURL)tiles.setUrl(config.tileURL);me=await api('/api/me');navigation.reset({view:'layers',list:null,place:null});$('#account-button').textContent=me.name.slice(0,1).toUpperCase();$('#account-button').title=me.name;const remote=await api('/api/state');if(remote.revision===0){state.revision=0;await persist()}else{state=remote}$('#sync-status').textContent='Synced with Gravitas';renderPanel();renderMap();refreshFriends()}catch(e){if(e.status!==401)$('#sync-status').textContent='Exploring on this device'}if(sessionStorage.getItem('atlas-invite'))acceptPendingInvite();if(new URLSearchParams(location.search).get('login')==='failed')toast('Sign-in wasn’t completed. Please try again.');if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{})}
setInterval(()=>{if(!document.hidden){friendData=friendData.map(f=>f.sharing&&Date.now()/1000-f.updated>=120?{...f,sharing:false}:f);renderMap();refreshFriends()}},30000);init();
