const $=selector=>document.querySelector(selector);
const roleSelect=$("#role-select");
let role=roleSelect.value;
let hospitals=[];
let selectedEncounterId=null;
let overviewCache=null;

function escapeHtml(value=""){
  return String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
}
async function api(path,options={}){
  const headers={"content-type":"application/json","x-demo-role":role,...(options.headers||{})};
  const response=await fetch(path,{...options,headers});
  let payload={};
  try{payload=await response.json();}catch{}
  if(!response.ok){
    const error=new Error(payload.error?.message||"La operación no pudo completarse.");
    error.status=response.status;error.code=payload.error?.code;
    throw error;
  }
  return payload.data;
}
function feedback(element,message,type="info"){
  element.textContent=message;
  element.className="feedback "+type;
}
function renderSummary(overview){
  const totals=overview.totals;
  $("#summary").innerHTML=[
    ["Hospitales",totals.hospitals,"Perfiles sintéticos"],
    ["Camas inventariadas",totals.inventoryBeds,"Inventario persistido"],
    ["Camas ocupadas",totals.occupiedBeds,"Asignaciones activas"],
    ["Encuentros activos",totals.activeEncounters,"No egresados ni cancelados"],
    ["Traslados",totals.transfers,"Eventos de traslado registrados"]
  ].map(item=>'<article class="summary-card"><small>'+item[0]+'</small><strong>'+Number(item[1]).toLocaleString("es-MX")+'</strong><span>'+item[2]+'</span></article>').join("");
}
function renderHospitals(overview){
  $("#hospital-cards").innerHTML=overview.hospitals.map(h=>{
    const rate=h.inventory_beds?Math.round(100*h.occupied_beds/h.inventory_beds):0;
    return '<article class="hospital-card"><div class="hospital-card-head"><strong>'+escapeHtml(h.short_name)+'</strong><span>SINTÉTICO</span></div>'+
      '<small>'+escapeHtml(h.provider)+' · '+escapeHtml(h.municipality)+'</small>'+
      '<div class="hospital-capacity"><b>'+Number(h.capacity_reference_beds).toLocaleString("es-MX")+'</b><span>camas de referencia del perfil</span></div>'+
      '<div class="hospital-stats"><div><small>Inventario</small><b>'+h.inventory_beds+'</b></div><div><small>Ocupadas</small><b>'+h.occupied_beds+'</b></div><div><small>Disponibles</small><b>'+h.available_beds+'</b></div></div>'+
      '<div class="occupancy"><div><span>Ocupación modelada</span><b>'+rate+'%</b></div><i><span class="width-'+rate+'"></span></i></div></article>';
  }).join("");
}
function fillServices(hospitalId,targetId){
  const hospital=hospitals.find(item=>item.id===hospitalId);
  const target=$(targetId);
  target.innerHTML=(hospital?.services||[]).map(service=>'<option value="'+escapeHtml(service.id)+'">'+escapeHtml(service.name)+'</option>').join("");
}
function renderJourneys(rows){
  $("#journey-count").textContent=rows.length+" registros";
  $("#journey-rows").innerHTML=rows.length?rows.map(row=>{
    const state=row.status==="reviewed"?"En revisión simulada":row.status==="discharged"?"Egresado":row.status==="in_care"?"En atención":row.status;
    return '<tr><td><strong>'+escapeHtml(row.patient_reference)+'</strong><small>'+escapeHtml(row.encounter_id)+'</small></td>'+
      '<td>'+escapeHtml(row.short_name)+'</td><td>'+escapeHtml(row.service_name||"—")+'</td>'+
      '<td><span class="status-pill">'+escapeHtml(state)+'</span></td><td>'+escapeHtml(row.bed_code||"Sin cama activa")+'</td>'+
      '<td><button type="button" class="table-button" data-open="'+escapeHtml(row.encounter_id)+'">Ver detalle</button></td></tr>';
  }).join(""):'<tr><td colspan="6" class="empty">Todavía no hay encuentros persistidos.</td></tr>';
}
async function refresh(){
  try{
    const [overviewData,hospitalData,journeyData]=await Promise.all([
      api("/api/synthetic-operations/overview"),
      api("/api/synthetic-operations/hospitals"),
      api("/api/synthetic-operations/journeys")
    ]);
    overviewCache=overviewData;hospitals=hospitalData;
    renderSummary(overviewData);renderHospitals(overviewData);renderJourneys(journeyData);
    if(!$("#hospital-select").options.length){
      $("#hospital-select").innerHTML=hospitals.map(h=>'<option value="'+escapeHtml(h.id)+'">'+escapeHtml(h.shortName)+'</option>').join("");
      fillServices($("#hospital-select").value,"#service-select");
    }
    if(selectedEncounterId) await showDetail(selectedEncounterId);
  }catch(error){
    $("#summary").innerHTML='<div class="error-panel">'+escapeHtml(error.message)+'<small>Verifica que MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL y las migraciones del esquema sintético estén configuradas.</small></div>';
  }
}
async function showDetail(encounterId){
  selectedEncounterId=encounterId;
  const detail=await api("/api/synthetic-operations/journeys/"+encodeURIComponent(encounterId));
  const encounter=detail.encounter;
  const eventRows=detail.events.map(event=>'<li><span class="event-version">v'+event.event_version+'</span><div><strong>'+escapeHtml(event.event_type)+'</strong><small>'+escapeHtml(event.actor_role)+' · '+escapeHtml(new Date(event.recorded_at).toLocaleString("es-MX"))+'</small></div><span class="synthetic-label">SYNTHETIC_ONLY</span></li>').join("");
  const observationRows=detail.observations.map(item=>'<li>'+escapeHtml(item.metric_code)+': <b>'+escapeHtml(item.value_numeric)+' '+escapeHtml(item.unit_code)+'</b></li>').join("");
  const review=detail.reviews[0];
  const voiceSessionRows=(detail.voiceSessions||[]).map(session=>
    '<li><b>'+escapeHtml(session.status)+'</b> · '+escapeHtml(session.encryption_algorithm||"Sin audio custodiado")+
    ' · SHA-256 '+escapeHtml(session.source_sha256||"pendiente")+
    ' · revisión '+escapeHtml(session.review_type||"pendiente")+
    ' · atestación clínica '+String(Boolean(session.clinical_attestation))+'</li>'
  ).join("");
  const voiceEventRows=(detail.voiceEvents||[]).map(event=>
    '<li><span class="event-version">v'+escapeHtml(event.event_version)+'</span><div><strong>'+
    escapeHtml(event.event_type)+'</strong><small>'+escapeHtml(event.actor_role)+' · '+
    escapeHtml(new Date(event.recorded_at).toLocaleString("es-MX"))+'</small></div>'+
    '<span class="synthetic-label">SYNTHETIC_ONLY</span></li>'
  ).join("");
  const destinationHospitals=hospitals.filter(item=>item.id!==encounter.hospital_id);
  const canOperate=["director","nurse","admissions"].includes(role);
  const terminal=encounter.status==="discharged"||encounter.status==="cancelled";
  $("#journey-detail").innerHTML=
    '<div class="detail-overview"><div><small>Paciente sintético</small><strong>'+escapeHtml(encounter.patient_reference)+'</strong></div>'+
    '<div><small>Estado</small><strong>'+escapeHtml(encounter.status)+'</strong></div>'+
    '<div><small>Hospital actual</small><strong>'+escapeHtml(encounter.short_name)+'</strong></div>'+
    '<div><small>Servicio</small><strong>'+escapeHtml(encounter.service_name||"—")+'</strong></div>'+
    '<div><small>Cama activa</small><strong>'+escapeHtml(encounter.bed_code||"—")+'</strong></div></div>'+
    '<div class="detail-columns"><section><h3>Eventos persistidos</h3><ol class="timeline">'+eventRows+'</ol></section>'+
    '<section><h3>Datos asociados</h3><b>Observaciones sintéticas</b><ul>'+observationRows+'</ul>'+
    '<b>Notas de evolución</b><ul>'+detail.evolutions.map(item=>'<li>'+escapeHtml(item.note)+'</li>').join("")+'</ul>'+
    '<b>Consulta solicitada</b><ul>'+detail.consultations.map(item=>'<li>'+escapeHtml(item.specialty_code)+' · '+escapeHtml(item.status)+'</li>').join("")+'</ul>'+
    '<div class="review-note"><b>Checkpoint de revisión</b><p>'+escapeHtml(review?.review_decision||"Sin revisión")+' · '+escapeHtml(review?.review_type||"")+'</p><small>Atestación clínica: '+String(Boolean(review?.clinical_attestation))+' (siempre false en este módulo).</small></div>'+
    '<div class="review-note"><b>HPSIE · Custodia de voz vinculada</b>'+
    '<p>Sesiones persistidas en el mismo encuentro sintético: '+(detail.voiceSessions||[]).length+'</p>'+
    '<ul>'+(voiceSessionRows||'<li>Sin sesiones de voz vinculadas.</li>')+'</ul>'+
    '<b>Eventos de voz append-only</b><ol class="timeline">'+(voiceEventRows||'<li>Sin eventos de voz.</li>')+'</ol>'+
    '<small>El original permanece en el volumen local cifrado. La transcripción es candidata y la revisión es simulada; no constituye firma clínica.</small>'+
    '<p><a class="mini-btn" href="/synthetic-voice.html">Abrir HPSIE Voice Lab ↗</a></p></div></section></div>'+
    (canOperate&&!terminal?'<div class="transition-actions"><form id="transfer-form"><h3>Traslado sintético</h3><label>Hospital destino<select id="destination-hospital">'+destinationHospitals.map(item=>'<option value="'+escapeHtml(item.id)+'">'+escapeHtml(item.shortName)+'</option>').join("")+'</select></label><label>Servicio destino<select id="destination-service"></select></label><button type="submit" class="secondary-button">Trasladar</button></form><div class="discharge-action"><h3>Egreso</h3><p>Libera la cama y cierra el encuentro en una transacción.</p><button type="button" id="discharge-button" class="danger-button">Registrar egreso sintético</button></div></div>':'')+
    '<div id="detail-feedback" class="feedback" role="status"></div>';
  const dest=$("#destination-hospital");
  if(dest) fillServices(dest.value,"#destination-service");
}
$("#hospital-select").addEventListener("change",event=>fillServices(event.target.value,"#service-select"));
$("#role-select").addEventListener("change",async event=>{
  role=event.target.value;
  $("#create-button").disabled=!["director","nurse","admissions"].includes(role);
  if(selectedEncounterId) await showDetail(selectedEncounterId);
});
$("#journey-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const form=new FormData(event.currentTarget);
  const button=$("#create-button");
  const feedbackTarget=$("#create-feedback");
  button.disabled=true;feedback(feedbackTarget,"Guardando recorrido en PostgreSQL…");
  try{
    const consultation=form.get("consultationSpecialty");
    const body={
      hospitalId:form.get("hospitalId"),serviceId:form.get("serviceId"),
      triageAcuity:Number(form.get("triageAcuity")),
      ageYears:Number(form.get("ageYears")),sexAtRegistration:form.get("sexAtRegistration"),
      observations:[{metricCode:"heart_rate",value:82,unitCode:"bpm"},{metricCode:"oxygen_saturation",value:97,unitCode:"%"}],
      evolutionNote:form.get("evolutionNote"),
      idempotencyKey:"journey-create-"+crypto.randomUUID()
    };
    if(consultation) body.consultationSpecialty=consultation;
    const result=await api("/api/synthetic-operations/journeys",{method:"POST",body:JSON.stringify(body)});
    selectedEncounterId=result.data.encounter.id;
    feedback(feedbackTarget,"Recorrido creado y persistido. Referencia: "+result.data.patient.reference,"success");
    await refresh();await showDetail(selectedEncounterId);
    $("#detail-panel").scrollIntoView({behavior:"smooth",block:"start"});
  }catch(error){feedback(feedbackTarget,error.message,"error");}
  finally{button.disabled=!["director","nurse","admissions"].includes(role);}
});
$("#refresh-button").addEventListener("click",refresh);
$("#journey-rows").addEventListener("click",async event=>{
  const button=event.target.closest("[data-open]");
  if(!button)return;
  try{await showDetail(button.dataset.open);$("#detail-panel").scrollIntoView({behavior:"smooth",block:"start"});}
  catch(error){window.alert(error.message);}
});
$("#journey-detail").addEventListener("change",event=>{
  if(event.target.id==="destination-hospital") fillServices(event.target.value,"#destination-service");
});
$("#journey-detail").addEventListener("submit",async event=>{
  if(event.target.id!=="transfer-form")return;
  event.preventDefault();
  const feedbackTarget=$("#detail-feedback");
  try{
    const result=await api("/api/synthetic-operations/journeys/"+selectedEncounterId+"/transfer",{
      method:"POST",body:JSON.stringify({
        destinationHospitalId:$("#destination-hospital").value,
        destinationServiceId:$("#destination-service").value,
        idempotencyKey:"journey-transfer-"+crypto.randomUUID()
      })
    });
    feedback(feedbackTarget,"Traslado confirmado y persistido.","success");
    await refresh();await showDetail(selectedEncounterId);
  }catch(error){feedback(feedbackTarget,error.message,"error");}
});
$("#journey-detail").addEventListener("click",async event=>{
  if(event.target.id!=="discharge-button")return;
  try{
    const result=await api("/api/synthetic-operations/journeys/"+selectedEncounterId+"/discharge",{
      method:"POST",body:JSON.stringify({
        idempotencyKey:"journey-discharge-"+crypto.randomUUID(),
        dischargeSummary:"Egreso sintético registrado desde la interfaz de demostración."
      })
    });
    feedback($("#detail-feedback"),"Egreso registrado. La cama quedó disponible.","success");
    await refresh();await showDetail(selectedEncounterId);
  }catch(error){feedback($("#detail-feedback"),error.message,"error");}
});
$("#create-button").disabled=!["director","nurse","admissions"].includes(role);
refresh();
