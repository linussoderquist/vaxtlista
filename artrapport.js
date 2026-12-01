/* Artportalens öppna fynd, publicerade via GBIF. */
(() => {
  "use strict";
  const dataset = "38b4c89f-584c-41bb-bd8f-cd1def33e92f";
  const radians = Math.PI / 180;
  const earth = 6371000;
  const limit = 3000;
  function distance(lat, lon, y, x) {
    const a = Math.sin((lat-y)*radians/2)**2 +
      Math.cos(lat*radians)*Math.cos(y*radians)*Math.sin((lon-x)*radians/2)**2;
    return 2*earth*Math.asin(Math.sqrt(Math.min(1,a)));
  }
  async function occurrences(lat, lon, radius, signal, progress) {
    const dy = radius / earth / radians;
    const dx = dy / Math.cos((Math.abs(lat)+dy)*radians);
    const params = new URLSearchParams({datasetKey:dataset, country:"SE", kingdomKey:"6",
      hasCoordinate:"true", hasGeospatialIssue:"false", limit:"300",
      decimalLatitude:[lat-dy,lat+dy].join(","), decimalLongitude:[lon-dx,lon+dx].join(",")});
    const points = new Map();
    let offset = 0;
    while (offset < limit) {
      params.set("offset",offset);
      const response = await fetch("https://api.gbif.org/v1/occurrence/search?"+params,{signal});
      if (!response.ok) throw new Error("GBIF svarade med "+response.status+". Försök igen.");
      const page = await response.json();
      if (!Array.isArray(page.results) || typeof page.endOfRecords !== "boolean") throw new Error("Ofullständigt svar från GBIF.");
      for (const obs of page.results) {
        if (!["PRESENT","DETECTED"].includes(obs.occurrenceStatus) || !Number.isFinite(obs.decimalLatitude) || !Number.isFinite(obs.decimalLongitude)) continue;
        const meters = distance(lat,lon,obs.decimalLatitude,obs.decimalLongitude);
        if (meters <= radius) points.set(obs.key,{obs,meters});
      }
      offset += page.results.length;
      progress(offset);
      if (page.endOfRecords) return {points,partial:false};
      if (!page.results.length) break;
    }
    return {points,partial:true};
  }
  function recommend(points, plants, scoring) {
    const byId = new Map(plants.map(p => [p["Dyntaxa ID number"],p]));
    const groups = new Map();
    for (const {obs,meters} of points.values()) {
      const ids = [obs.acceptedNameUsageID,obs.taxonID].map(v => /dyntaxa\.se:Taxon:(\d+)$/i.exec(v)?.[1]);
      const id = ids.find(value => value && byId.has(value));
      const plant = byId.get(id);
      if (!plant || plant.nursery || String(plant["Time of immigration"]).trim() !== "0") continue;
      if (!groups.has(id)) {
        const score = scoring(plant);
        groups.set(id,score && !score.excluded ? {plant,score,locations:[],nearest:Infinity} : null);
      }
      const group = groups.get(id);
      if (group) {
        group.locations.push([obs.decimalLatitude,obs.decimalLongitude]);
        group.nearest = Math.min(meters,group.nearest);
      }
    }
    return [...groups.values()].filter(Boolean).sort((a,b)=>b.score.total-a.score.total || a.nearest-b.nearest ||
      a.plant["Scientific name"].localeCompare(b.plant["Scientific name"],"sv"));
  }
  // Upper distance in metres for each NordicTraits dispersal distance class.
  const dispersalMeters = [null, 1, 5, 15, 150, 500, 1500, 5000];
  function connectivity(locations, center, distanceClass) {
    const threshold = dispersalMeters[distanceClass];
    if (!threshold) return null;
    const linked = locations.filter(point => distance(...center, ...point) <= threshold);
    let before = 0;
    const earlierNeighbors = locations.map((point, i) => {
      const neighbors = [];
      for (let j = 0; j < i; j++) {
        if (distance(...point, ...locations[j]) <= threshold) neighbors.push(j);
      }
      before += neighbors.length;
      // The report contains at most 3,000 observations.
      return Uint16Array.from(neighbors);
    });
    return {threshold, before, linked, earlierNeighbors, gain: linked.length, after: before + linked.length};
  }
  if (typeof module !== "undefined") {module.exports={recommend,occurrences,distance,connectivity}; return;}
  const get = id => document.getElementById(id);
  const form = get("reportForm"), status = get("reportStatus"), results = get("reportResults");
  const latitude = get("reportLat"), longitude = get("reportLon"), range = get("reportRadius");
  let siteMap, marker, circle, sightings, controller, suggestions = [];

  // Use one transparent map layer even when thousands of links join the findings.
  function existingLinksLayer(locations, earlierNeighbors) {
    const canvas = L.DomUtil.create("canvas", "leaflet-zoom-hide");
    canvas.style.pointerEvents = "none";
    canvas.setAttribute("aria-hidden", "true");
    let frame;

    function redraw() {
      cancelAnimationFrame(frame);
      const size = siteMap.getSize();
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(size.x * scale);
      canvas.height = Math.round(size.y * scale);
      canvas.style.width = size.x + "px";
      canvas.style.height = size.y + "px";
      L.DomUtil.setPosition(canvas, siteMap.containerPointToLayerPoint([0, 0]));
      const ctx = canvas.getContext("2d");
      ctx.scale(scale, scale);
      ctx.strokeStyle = "#4d99b2";
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 2;
      const points = locations.map(point => siteMap.latLngToContainerPoint(point));
      let next = 0;
      function drawBatch() {
        const until = performance.now() + 8;
        do {
          const point = points[next];
          for (const j of earlierNeighbors[next]) {
            const neighbor = points[j];
            if (point.equals(neighbor)) continue;
            ctx.beginPath();
            ctx.moveTo(point.x, point.y);
            ctx.lineTo(neighbor.x, neighbor.y);
            ctx.stroke();
          }
          next++;
        } while (next < points.length && performance.now() < until);
        if (next < points.length) frame = requestAnimationFrame(drawBatch);
      }
      drawBatch();
    }

    const layer = new L.Layer();
    layer.onAdd = () => {
      siteMap.getPane("overlayPane").prepend(canvas);
      redraw();
    };
    layer.onRemove = () => {
      cancelAnimationFrame(frame);
      canvas.remove();
    };
    layer.getEvents = () => ({moveend: redraw, resize: redraw});
    return layer;
  }
  function reset() {
    controller?.abort(); controller = null;
    results.replaceChildren(); suggestions=[]; status.textContent="";
    sightings?.clearLayers();
    if (marker) { marker.remove(); circle.remove(); marker=null; }
    if (!siteMap || !latitude.validity.valid || !longitude.validity.valid) return;
    const center = [latitude.valueAsNumber,longitude.valueAsNumber];
    marker=L.marker(center).addTo(siteMap);
    circle=L.circle(center,{radius:Number(range.value),color:"#215440",fillOpacity:.1}).addTo(siteMap);
  }
  function open() {
    if (!siteMap && globalThis.L) {
      siteMap=L.map("reportMap").setView([62.5,15],5);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(siteMap);
      sightings=L.layerGroup().addTo(siteMap);
      siteMap.on("click",({latlng})=>{
        latitude.value=latlng.lat.toFixed(6); longitude.value=latlng.lng.toFixed(6); reset();
        if (!form.checkValidity()) status.textContent="Välj en punkt i Sverige.";
      });
    }
    if (siteMap) requestAnimationFrame(()=>siteMap.invalidateSize());
    syncButtons();
  }
  function syncButtons() {
    const selected = new Set(rows.map(r=>match(r.name)?.["Dyntaxa ID number"]));
    for (const button of results.querySelectorAll("[data-add]")) {
      const plant=suggestions[Number(button.dataset.add)].plant;
      button.disabled=selected.has(plant["Dyntaxa ID number"]);
      button.textContent=button.disabled?"Tillagd i Växtval":"Lägg till i Växtval";
    }
  }
  form.addEventListener("input",reset);
  form.addEventListener("submit",async event=>{
    event.preventDefault(); reset();
    if (!ready || !national || !eu || !risks) {status.textContent="Väntar på växt- och riskunderlaget. Försök igen eller ladda om sidan.";return;}
    const lat=latitude.valueAsNumber,lon=longitude.valueAsNumber,radius=Number(range.value);
    if (circle) siteMap.fitBounds(circle.getBounds(),{padding:[12,12]});
    const request=new AbortController(); controller=request;
    const timer=setTimeout(()=>request.abort(),90000);
    status.textContent="Hämtar fynd från Artportalen via GBIF …";
    try {
      const data=await occurrences(lat,lon,radius,request.signal,n=>{
        if(controller===request) status.textContent=n.toLocaleString("sv-SE")+" fyndposter genomgångna …";
      });
      if(controller!==request)return;
      suggestions=recommend(data.points,catalog,plant=>{
        const entry=scoreEntry({name:plant["Scientific name"]});
        if(entry.key!==plant["Dyntaxa ID number"]) return null;
        const score=PlantListScore.calculate([entry]);
        return {...score.items[0],partial:Boolean(score.missing || !plannerRedlist)};
      });
      status.textContent=(data.partial?"Delrapport – gränsen för hämtningen nåddes. Minska radien för bättre täckning. ":"")+
        data.points.size+" växtfynd inom radien. "+suggestions.length+" planteringsförslag.";
      if (!suggestions.length) return;
      for (const group of suggestions) {
        const record = PlantDataView.getSpecies(traits, group.plant["Dyntaxa ID number"], group.plant["Scientific name"]);
        group.network = connectivity(group.locations, [lat, lon], record?.values.dispersal_distance_class);
      }
      results.innerHTML = '<h2>Planteringsförslag</h2><label>Sortera efter <select data-order><option value="score">Planteringspoäng</option><option value="links">Flest nya länkar</option></select></label> <label><input type="checkbox" data-positive> Visa endast arter som får nya länkar</label>' +
        '<p>Blå linjer knyter ihop fynd av samma art inom spridningsavståndet. Gröna linjer visar vilka fynd planteringsplatsen når. Avståndet är den övre gränsen för artens spridningsklass i NordicTraits.</p><div data-list></div>';
      renderList();

    } catch (error) {
      if(controller===request) status.textContent=request.signal.aborted?"Sökningen tog för lång tid. Prova en mindre radie.":"Kunde inte hämta fynd. "+error.message;
    } finally {clearTimeout(timer);}
  });
  function renderList() {
    const list = results.querySelector("[data-list]");
    const positive = results.querySelector("[data-positive]").checked;
    const indices = suggestions.map((_, i) => i).filter(i => !positive || suggestions[i].network?.gain > 0);
    if (results.querySelector("[data-order]").value === "links") {
      indices.sort((a,b) => (suggestions[b].network?.gain ?? -1) - (suggestions[a].network?.gain ?? -1));
    }
    if (!indices.length) {
      list.textContent = "Inga arter i rapporten får nya länkar.";
      return;
    }
      list.innerHTML="<ol>"+indices.map(i=>{
        const {plant,score,locations,nearest,network}=suggestions[i];
        return '<li><strong>'+esc(plant["Svenskt namn"] || plant["Scientific name"])+'</strong> · '+score.total+' poäng'+(score.partial?' (delunderlag)':'')+
        '<small><i>'+esc(plant["Scientific name"])+'</i> · '+locations.length+' fynd · närmaste fynd '+Math.round(nearest)+' m</small>'+
        (network ? '<small>Länkar före och efter plantering: '+network.before+' → '+network.after+' (+'+network.gain+') · spridningsavstånd '+network.threshold+' m</small>' : '<small>Spridningsavstånd saknas</small>')+
        (siteMap?'<button type="button" data-show="'+i+'">Visa fynd</button> ':'')+'<button type="button" data-add="'+i+'">Lägg till i Växtval</button></li>';}).join("")+"</ol>";
    syncButtons();
  }
  results.addEventListener("change", () => {
    sightings?.clearLayers();
    renderList();
  });
  results.addEventListener("click",event=>{
    const button=event.target.closest("button");
    if (!button)return;
    if (button.dataset.show!==undefined) {
      const group=suggestions[Number(button.dataset.show)]; sightings.clearLayers();
      if (group.network?.before > 0) {
        existingLinksLayer(group.locations, group.network.earlierNeighbors).addTo(sightings);
      }
      for (const point of group.network?.linked || []) {
        L.polyline([marker.getLatLng(), point], {color:"#275b48", weight:2}).addTo(sightings);
      }
      for(const coords of group.locations) L.circleMarker(coords,{radius:4,color:"#a23f29"}).addTo(sightings);
      siteMap.fitBounds(circle.getBounds());
    } else if (button.dataset.add!==undefined && !button.disabled) {
      rows.push({name:suggestions[Number(button.dataset.add)].plant["Scientific name"]}); save(); syncButtons();
    }
  });
  globalThis.ArtReport={open};
})();