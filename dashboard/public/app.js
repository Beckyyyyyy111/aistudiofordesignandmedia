// --- tabs ---
document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`panel-${btn.dataset.tab}`).classList.add("active");
  });
});

// --- lightbox ---
const lightbox = document.getElementById("lightbox");
const lightboxImg = document.getElementById("lightbox-img");
function openLightbox(src) {
  lightboxImg.src = src;
  lightbox.hidden = false;
}
lightbox.addEventListener("click", () => (lightbox.hidden = true));

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function appendLog(logEl, line, streamName) {
  const div = document.createElement("div");
  div.className = "line" + (streamName === "stderr" ? " stderr" : "");
  div.textContent = line;
  logEl.appendChild(div);
  logEl.scrollTop = logEl.scrollHeight;
}

function cacheBust(url) {
  if (!url) return url;
  return `${url}${url.includes("?") ? "&" : "?"}v=${Date.now()}`;
}

// ============ DESIGN AGENT ============

const dGenerateBtn = document.getElementById("d-generate");
const dLogCard = document.getElementById("d-log-card");
const dLog = document.getElementById("d-log");
const dResultCard = document.getElementById("d-result-card");
const dResult = document.getElementById("d-result");
const dErrorCard = document.getElementById("d-error-card");
const dErrorText = document.getElementById("d-error-text");

function syncPosterSizeUi() {
  const isPoster = document.getElementById("d-format").value === "poster";
  document.getElementById("d-poster-size-fields").hidden = !isPoster;
  document.getElementById("d-custom-size").hidden = document.getElementById("d-poster-size").value !== "custom";
  document.getElementById("d-n").disabled = isPoster;
  if (isPoster) document.getElementById("d-n").value = "1";
}
document.getElementById("d-format").addEventListener("change", syncPosterSizeUi);
document.getElementById("d-poster-size").addEventListener("change", syncPosterSizeUi);
syncPosterSizeUi();

function renderDesignResult(metadata) {
  const images = metadata.images ?? [];
  const psds = metadata.psds ?? [];
  const refs = metadata.references ?? [];

  let html = "";
  if (metadata.editors?.length && metadata.runId) {
    const editor = metadata.editors[0];
    const displayWidth = Math.min(520, editor.width);
    const displayHeight = Math.round(editor.height * displayWidth / editor.width);
    html += `<p class="editor-hint">Click text to edit; drag text and sponsor logos to reposition them.</p>
      <div class="editor-canvas design-editor-canvas" id="d-editor-canvas" style="width:${displayWidth}px;height:${displayHeight}px">
        <img class="editor-bg" id="d-editor-bg" src="${editor.backgroundUrl}" />
      </div>
      <div class="toolbar"><button class="btn-ghost" id="d-add-text">+ Add Text</button><button class="btn-ghost primary" id="d-save-poster">💾 Save Poster</button></div>`;
  } else {
    images.forEach((src) => { html += `<img src="${src}" onclick="openLightbox('${src}')" />`; });
  }

  html += `<div class="badges">`;
  html += `<span class="badge">${images.length} image(s)</span>`;
  if (psds.length) html += `<span class="badge success">${psds.length} layered PSD</span>`;
  html += `</div>`;

  if (psds.length) {
    html += `<div class="download-links">`;
    psds.forEach((p, i) => (html += `<a href="${p}" download>Download PSD ${i + 1}</a>`));
    html += `</div>`;
  }

  if (metadata.insights) {
    html += `<div class="insights-list"><div class="insight">${escapeHtml(metadata.insights)}</div></div>`;
  }

  if (refs.length) {
    html += `<div class="refs-list">`;
    refs.forEach((r) => (html += `<a href="${r.url}" target="_blank" rel="noopener">↗ ${escapeHtml(r.title)}</a>`));
    html += `</div>`;
  }

  dResult.innerHTML = html;
  dResultCard.hidden = false;
  if (metadata.editors?.length && metadata.runId) wireDesignEditor(metadata, metadata.editors[0]);
}

function wireDesignEditor(metadata, editor) {
  const canvas = document.getElementById("d-editor-canvas");
  const scale = Math.min(520, editor.width) / editor.width;
  const layers = (editor.textLayers || []).map(l => ({...l, isNew:false}));
  const stickers = (editor.stickers || []).map(s => ({...s}));
  const deleted = new Set();
  const deletedStickers = new Set();

  function drag(el, state, apply) {
    el.addEventListener("pointerdown", e => {
      if (e.button !== 0 || e.target.closest("input,select,button,[contenteditable]")) return;
      e.preventDefault(); el.setPointerCapture(e.pointerId);
      const x=e.clientX,y=e.clientY,left=state.left,top=state.top;
      const move=ev=>{state.left=left+(ev.clientX-x)/scale;state.top=top+(ev.clientY-y)/scale;apply();};
      const up=()=>{el.removeEventListener("pointermove",move);el.removeEventListener("pointerup",up);};
      el.addEventListener("pointermove",move);el.addEventListener("pointerup",up);
    });
  }
  function addSticker(s) {
    const wrap=document.createElement("div"); wrap.className="editor-sticker-wrap";
    const img=document.createElement("img"); img.className="editor-sticker"; img.src=cacheBust(s.url); img.draggable=false;
    const remove=document.createElement("button"); remove.className="sticker-delete-btn"; remove.type="button"; remove.title="Delete image"; remove.textContent="🗑";
    wrap.appendChild(img);wrap.appendChild(remove);
    const apply=()=>{wrap.style.left=s.left*scale+"px";wrap.style.top=s.top*scale+"px";wrap.style.width=s.width*scale+"px";wrap.style.height=s.height*scale+"px";};
    remove.addEventListener("click",e=>{e.stopPropagation();deletedStickers.add(s.name);stickers.splice(stickers.indexOf(s),1);wrap.remove();});
    apply(); drag(wrap,s,apply); canvas.appendChild(wrap);
  }
  function addLayer(l) {
    const item=document.createElement("div"); item.className="editor-item";
    item.innerHTML=`<div class="editor-drag-handle">⠿</div><div class="editor-mini-toolbar"><input class="size-input" type="number" min="8" max="240" value="${Math.round(l.fontSize)}"><select class="font-select">${fontOptionsHtml(l.fontFamily)}</select><button class="delete-btn">🗑</button></div><div class="editor-text" contenteditable="true"></div>`;
    const text=item.querySelector(".editor-text"); text.textContent=l.text.replace(/\r/g,"\n");
    const apply=()=>{item.style.left=l.left*scale+"px";item.style.top=l.top*scale+"px";text.style.fontSize=l.fontSize*scale+"px";text.style.fontWeight=l.bold?"700":"400";text.style.fontFamily=fontCss(l.fontFamily);text.style.color=l.color?`rgb(${l.color.r},${l.color.g},${l.color.b})`:"white";text.style.maxWidth=(editor.width-l.left-30)*scale+"px";};
    apply(); drag(item.querySelector(".editor-drag-handle"),l,apply);
    item.querySelector(".size-input").addEventListener("change",e=>{l.fontSize=Number(e.target.value)||l.fontSize;apply();});
    item.querySelector(".font-select").addEventListener("change",e=>{l.fontFamily=e.target.value;apply();});
    item.querySelector(".delete-btn").addEventListener("click",()=>{if(!l.isNew)deleted.add(l.name);layers.splice(layers.indexOf(l),1);item.remove();});
    text.addEventListener("input",()=>{l.text=text.textContent.replace(/\n/g,"\r");}); canvas.appendChild(item);
  }
  stickers.forEach(addSticker); layers.forEach(addLayer);
  document.getElementById("d-add-text").addEventListener("click",()=>{const l={name:`Custom ${Date.now()}`,text:"New text",left:100,top:500,fontSize:38,color:{r:255,g:255,b:255},fontFamily:"arial",isNew:true};layers.push(l);addLayer(l);});
  document.getElementById("d-save-poster").addEventListener("click",async e=>{
    const btn=e.currentTarget;btn.disabled=true;btn.textContent="Saving…";
    try {
      const edits={},positions={},fonts={}; const newLayers=[];
      layers.forEach(l=>{if(l.isNew)newLayers.push(l);else{edits[l.name]=l.text;positions[l.name]={left:l.left,top:l.top,fontSize:l.fontSize};fonts[l.name]=l.fontFamily;}});
      const stickerPositions={};stickers.forEach(s=>stickerPositions[s.name]={left:s.left,top:s.top,width:s.width,height:s.height});
      const res=await fetch("/api/design/edit",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({runId:metadata.runId,editorIndex:0,edits,positions,fonts,newLayers,deletedLayers:[...deleted],deletedStickers:[...deletedStickers],stickerPositions})});
      const data=await res.json();if(!res.ok)throw new Error(data.message||"Save failed");data.metadata.runId=data.runId;renderDesignResult(data.metadata);loadDesignHistory();
    } catch(err){btn.disabled=false;btn.textContent="💾 Save Poster";alert("Save failed: "+err.message);}
  });
}

dGenerateBtn.addEventListener("click", async () => {
  const brief = document.getElementById("d-brief").value.trim();
  if (!brief) {
    alert("Brief is required.");
    return;
  }

  let assetId = "";
  const logoFiles = [...document.getElementById("d-sponsor-logos").files];
  const files = await Promise.all(logoFiles.map(file => new Promise((resolve, reject) => {
    const reader=new FileReader();reader.onload=()=>resolve({name:file.name,dataUrl:reader.result});reader.onerror=reject;reader.readAsDataURL(file);
  })));
  const uploadRes=await fetch("/api/design/assets",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({files,eventDetails:document.getElementById("d-event-details").value.trim()})});
  const upload=await uploadRes.json();if(!uploadRes.ok){alert(upload.message||"Logo upload failed");return;}assetId=upload.assetId;

  const params = new URLSearchParams({
    brief,
    format: document.getElementById("d-format").value,
    headline: document.getElementById("d-headline").value.trim(),
    subtitle: document.getElementById("d-subtitle").value.trim(),
    cta: document.getElementById("d-cta").value.trim(),
    n: document.getElementById("d-n").value.trim() || "1",
    layers: document.getElementById("d-layers").checked ? "true" : "false",
    assetId,
    stickerPrompt: document.getElementById("d-sticker-prompt").value.trim(),
    stickerCount: document.getElementById("d-sticker-count").value.trim() || "0",
  });
  const sizePreset = document.getElementById("d-poster-size").value;
  const [presetWidth, presetHeight] = sizePreset === "custom"
    ? [document.getElementById("d-poster-width").value, document.getElementById("d-poster-height").value]
    : sizePreset.split("x");
  params.set("posterWidth", presetWidth);
  params.set("posterHeight", presetHeight);

  dGenerateBtn.disabled = true;
  dGenerateBtn.textContent = "Generating…";
  dLogCard.hidden = false;
  dLog.innerHTML = "";
  dErrorCard.hidden = true;
  dResultCard.hidden = true;

  const es = new EventSource(`/api/design/stream?${params.toString()}`);

  es.addEventListener("log", (e) => {
    const { line, stream } = JSON.parse(e.data);
    appendLog(dLog, line, stream);
  });

  es.addEventListener("done", (e) => {
    const { runId, metadata } = JSON.parse(e.data);
    metadata.runId = runId;
    renderDesignResult(metadata);
    loadDesignHistory();
    cleanup();
  });

  es.addEventListener("error", (e) => {
    let message = "Generation failed.";
    try {
      message = JSON.parse(e.data).message;
    } catch {}
    dErrorText.textContent = message;
    dErrorCard.hidden = false;
    cleanup();
  });

  function cleanup() {
    es.close();
    dGenerateBtn.disabled = false;
    dGenerateBtn.textContent = "Generate";
  }
});

async function loadDesignHistory() {
  const el = document.getElementById("d-history");
  const res = await fetch("/api/design/history");
  const runs = await res.json();

  if (runs.length === 0) {
    el.innerHTML = `<p class="history-empty">No runs yet.</p>`;
    return;
  }

  el.innerHTML = runs
    .filter((r) => r.metadata.images?.length)
    .map(
      (r) => `
      <div class="history-item" data-run="${r.runId}">
        <img src="${r.metadata.images[0]}" />
        <div class="cap">${escapeHtml(r.metadata.brief ?? r.runId)}</div>
      </div>`
    )
    .join("");

  el.querySelectorAll(".history-item").forEach((item, i) => {
    item.addEventListener("click", () => {
      const run = runs.filter((r) => r.metadata.images?.length)[i];
      run.metadata.runId = run.runId;
      renderDesignResult(run.metadata);
      dResultCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });
}

// ============ AI DAILY ============

const gGenerateBtn = document.getElementById("g-generate");
const gLogCard = document.getElementById("g-log-card");
const gLog = document.getElementById("g-log");
const gResultCard = document.getElementById("g-result-card");
const gResult = document.getElementById("g-result");
const gErrorCard = document.getElementById("g-error-card");
const gErrorText = document.getElementById("g-error-text");

let currentDigestMetadata = null;

const FONT_OPTIONS = {
  arial: { label: "Arial", css: "Arial, Helvetica, sans-serif" },
  georgia: { label: "Georgia", css: "Georgia, 'Times New Roman', serif" },
  courier: { label: "Courier New", css: "'Courier New', Courier, monospace" },
  times: { label: "Times New Roman", css: "'Times New Roman', Times, serif" },
  verdana: { label: "Verdana", css: "Verdana, Geneva, sans-serif" },
};

function fontCss(key) {
  return (FONT_OPTIONS[key] ?? FONT_OPTIONS.arial).css;
}

function fontOptionsHtml(selected) {
  return Object.entries(FONT_OPTIONS)
    .map(([key, def]) => `<option value="${key}" ${key === (selected ?? "arial") ? "selected" : ""}>${def.label}</option>`)
    .join("");
}

function wirePublishButton(metadata, saveEdits) {
  const publishBtn = document.getElementById("g-publish-btn");
  if (!publishBtn) return;

  publishBtn.addEventListener("click", async () => {
    const caption = document.getElementById("g-instagram-caption")?.value ?? "";
    const hashtags = document.getElementById("g-instagram-hashtags")?.value ?? "";
    publishBtn.disabled = true;
    publishBtn.textContent = "Publishing…";

    try {
      const saved = await saveEdits();
      const res = await fetch("/api/digest/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runId: saved.runId, caption, hashtags }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Publish failed");

      data.metadata.runId = data.runId;
      renderDigestResult(data.metadata);
      loadDigestHistory();
    } catch (err) {
      publishBtn.disabled = false;
      publishBtn.textContent = "🚀 Publish to Instagram";
      alert("Publish failed: " + err.message);
    }
  });
}

function renderDigestResult(metadata) {
  currentDigestMetadata = metadata;
  const hasSlides = metadata.slides?.length > 0 && metadata.runId;

  // Per-slide mutable edit state, indexed like metadata.slides. Kept around across
  // slide-tab switches so unsaved edits on other slides aren't lost.
  const slideStates = hasSlides
    ? metadata.slides.map((slide) => ({
        name: slide.name,
        backgroundUrl: slide.backgroundUrl,
        psdPath: slide.psdPath,
        layerStates: (slide.textLayers || []).map((l) => ({ ...l, isNew: false })),
        stickerStates: (slide.stickers || []).map((s) => ({ ...s })),
        deletedNames: new Set(),
        customCounter: 0,
      }))
    : [];
  let activeSlide = 0;

  let html = "";

  if (hasSlides) {
    html += `<div class="slide-tabs" id="g-slide-tabs">`;
    metadata.slides.forEach((slide, i) => {
      html += `<button class="slide-tab ${i === 0 ? "active" : ""}" data-slide="${i}">${escapeHtml(slide.name)}</button>`;
    });
    html += `</div>`;

    const displayWidth = Math.min(420, metadata.slides[0].width);
    const displayHeight = Math.round(metadata.slides[0].height * (displayWidth / metadata.slides[0].width));
    html += `
      <p class="editor-hint">Click text to edit it. Drag the ⠿ handle to move text; drag the mascot directly. Switch slides with the tabs above.</p>
      <div class="editor-canvas" id="g-editor-canvas" style="width:${displayWidth}px;height:${displayHeight}px">
        <img class="editor-bg" id="g-editor-bg" src="${metadata.slides[0].backgroundUrl}" />
      </div>
      <div class="ai-logo-tools" id="g-ai-logo-tools">
        <input id="g-logo-prompt" type="text" maxlength="500" value="${escapeHtml(metadata.logoPrompt ?? "minimal futuristic AI news logo, simple geometric robot symbol")}" placeholder="Describe the AI logo style…" />
        <button class="btn-ghost" id="g-regenerate-logo">✨ Regenerate AI Logo</button>
      </div>`;
  } else if (metadata.imagePath) {
    // Cache-bust: re-rendered digests reuse the same filename, so force a fresh fetch.
    const src = `${metadata.imagePath}?v=${Date.now()}`;
    html += `<img src="${src}" onclick="openLightbox('${src}')" />`;
  }

  html += `<div class="toolbar">`;
  if (hasSlides) {
    html += `<button class="btn-ghost" id="g-add-text">+ Add Text</button>`;
    html += `<button class="btn-ghost" id="g-editor-save">💾 Save</button>`;
  }
  if (metadata.instagramMediaId) {
    html += `<button class="btn-ghost" disabled>✓ Published to Instagram</button>`;
  } else if (metadata.items?.length) {
    html += `<button class="btn-ghost primary" id="g-publish-btn">🚀 Publish to Instagram</button>`;
  }
  html += `</div>`;

  if (metadata.items?.length && !metadata.instagramMediaId) {
    html += `<div class="social-copy-tools">
      <label>Instagram caption</label>
      <textarea id="g-instagram-caption" rows="4" maxlength="2200" placeholder="Write an introduction, summary or call to action. Leave blank to use the automatic story list.">${escapeHtml(metadata.instagramCaption ?? "")}</textarea>
      <label>Hashtags</label>
      <input id="g-instagram-hashtags" type="text" value="${escapeHtml((metadata.instagramHashtags ?? []).join(" "))}" placeholder="#AIAgents #MachineLearning #FutureOfWork" />
      <p class="hint">#AI #ArtificialIntelligence #TechNews and the topic tag are added automatically.</p>
    </div>`;
  }

  html += `<div class="badges">`;
  if (metadata.topic) html += `<span class="badge">🏷 ${escapeHtml(metadata.topic)}</span>`;
  html += `<span class="badge">${(metadata.items ?? []).length} stories</span>`;
  if (hasSlides) html += `<span class="badge success">${metadata.slides.length}-slide carousel</span>`;
  if (metadata.instagramError) html += `<span class="badge error">Instagram publish failed</span>`;
  html += `</div>`;

  if (hasSlides) {
    const psdLinks = metadata.slides
      .map((s) => (s.psdPath ? `<a href="${s.psdPath}" download>PSD · ${escapeHtml(s.name)}</a>` : ""))
      .filter(Boolean)
      .join("");
    if (psdLinks) html += `<div class="download-links">${psdLinks}</div>`;
  }

  if (metadata.items?.length) {
    html += `<div class="item-list">`;
    metadata.items.forEach((item, i) => {
      html += `<div class="item-row">
        <div><span class="idx">${i + 1}.</span><span class="headline">${escapeHtml(item.headline)}</span></div>
        <div class="summary">${escapeHtml(item.summary)}</div>
        <span class="source">${escapeHtml(item.source)}</span>
      </div>`;
    });
    html += `</div>`;
  }

  if (metadata.insights?.length) {
    const letters = "ABCDEFGH";
    html += `<div class="insights-list">`;
    metadata.insights.forEach((insight, i) => {
      html += `<div class="insight"><span class="letter">${letters[i]}.</span>${escapeHtml(insight)}</div>`;
    });
    html += `</div>`;
  }

  gResult.innerHTML = html;
  gResultCard.hidden = false;

  if (!hasSlides) {
    wirePublishButton(metadata, async () => metadata);
    return;
  }

  const canvas = document.getElementById("g-editor-canvas");
  const bgImg = document.getElementById("g-editor-bg");
  const displayWidth = Math.min(420, metadata.slides[0].width);
  const scale = displayWidth / metadata.slides[0].width;

  function makeDraggable(el, state, onMove) {
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.classList.add("dragging");
      const startX = e.clientX;
      const startY = e.clientY;
      const startLeft = state.left;
      const startTop = state.top;

      function onPointerMove(ev) {
        const dx = (ev.clientX - startX) / scale;
        const dy = (ev.clientY - startY) / scale;
        state.left = startLeft + dx;
        state.top = startTop + dy;
        onMove();
      }
      function onPointerUp() {
        el.classList.remove("dragging");
        el.removeEventListener("pointermove", onPointerMove);
        el.removeEventListener("pointerup", onPointerUp);
      }
      el.addEventListener("pointermove", onPointerMove);
      el.addEventListener("pointerup", onPointerUp);
    });
  }

  function createStickerElement(state) {
    const img = document.createElement("img");
    img.className = "editor-sticker";
    img.src = cacheBust(state.url);
    img.draggable = false;
    img.addEventListener("dragstart", (e) => e.preventDefault());
    const apply = () => {
      img.style.left = `${state.left * scale}px`;
      img.style.top = `${state.top * scale}px`;
      img.style.width = `${state.width * scale}px`;
      img.style.height = `${state.height * scale}px`;
    };
    apply();
    makeDraggable(img, state, apply);
    canvas.appendChild(img);
  }

  function createTextItemElement(state, slideState) {
    const item = document.createElement("div");
    item.className = "editor-item";

    const handle = document.createElement("div");
    handle.className = "editor-drag-handle";
    handle.textContent = "⠿";
    item.appendChild(handle);

    const toolbar = document.createElement("div");
    toolbar.className = "editor-mini-toolbar";
    toolbar.innerHTML = `
      <input type="number" class="size-input" min="8" max="200" value="${Math.round(state.fontSize)}" title="Font size" />
      <select class="font-select" title="Font family">${fontOptionsHtml(state.fontFamily)}</select>
      <button type="button" class="delete-btn" title="Delete">🗑</button>
    `;
    item.appendChild(toolbar);

    const textDiv = document.createElement("div");
    textDiv.className = "editor-text";
    textDiv.contentEditable = "true";
    textDiv.dataset.layerName = state.name;
    textDiv.textContent = state.text.replace(/\r/g, "\n");
    item.appendChild(textDiv);

    const apply = () => {
      item.style.left = `${state.left * scale}px`;
      item.style.top = `${state.top * scale}px`;
      textDiv.style.fontSize = `${state.fontSize * scale}px`;
      textDiv.style.fontWeight = state.bold ? "700" : "400";
      textDiv.style.fontFamily = fontCss(state.fontFamily);
      textDiv.style.color = state.color ? `rgb(${state.color.r},${state.color.g},${state.color.b})` : "#111827";
      textDiv.style.maxWidth = `${displayWidth - state.left * scale - 8}px`;
    };
    apply();

    makeDraggable(handle, state, apply);

    toolbar.querySelector(".size-input").addEventListener("change", (e) => {
      const v = Number(e.target.value);
      if (v > 0) {
        state.fontSize = v;
        apply();
      }
    });

    toolbar.querySelector(".font-select").addEventListener("change", (e) => {
      state.fontFamily = e.target.value;
      apply();
    });

    toolbar.querySelector(".delete-btn").addEventListener("click", () => {
      if (!state.isNew) slideState.deletedNames.add(state.name);
      const idx = slideState.layerStates.indexOf(state);
      if (idx !== -1) slideState.layerStates.splice(idx, 1);
      item.remove();
    });

    canvas.appendChild(item);
  }

  // Reads current DOM text back into the active slide's state before it's torn down
  // (switching tabs) or read for saving — otherwise typed edits would be lost.
  function syncActiveSlideDom() {
    const slideState = slideStates[activeSlide];
    canvas.querySelectorAll(".editor-text").forEach((div) => {
      const state = slideState.layerStates.find((l) => l.name === div.dataset.layerName);
      if (state) state.text = div.textContent.replace(/\n/g, "\r");
    });
  }

  function renderActiveSlide() {
    canvas.querySelectorAll(".editor-item, .editor-sticker").forEach((el) => el.remove());
    const slideState = slideStates[activeSlide];
    bgImg.src = cacheBust(slideState.backgroundUrl);
    slideState.stickerStates.forEach(createStickerElement);
    slideState.layerStates.forEach((state) => createTextItemElement(state, slideState));
    const logoTools = document.getElementById("g-ai-logo-tools");
    if (logoTools) logoTools.hidden = !slideState.stickerStates.some((s) => s.name === "Mascot");
  }

  document.querySelectorAll(".slide-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      syncActiveSlideDom();
      document.querySelectorAll(".slide-tab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeSlide = Number(btn.dataset.slide);
      renderActiveSlide();
    });
  });

  renderActiveSlide();

  const addTextBtn = document.getElementById("g-add-text");
  addTextBtn.addEventListener("click", () => {
    const slideState = slideStates[activeSlide];
    slideState.customCounter += 1;
    const state = {
      name: `Custom ${Date.now()}_${slideState.customCounter}`,
      text: "New text",
      left: 100,
      top: 480,
      fontSize: 32,
      bold: false,
      color: { r: 17, g: 24, b: 39 },
      fontFamily: "arial",
      isNew: true,
    };
    slideState.layerStates.push(state);
    createTextItemElement(state, slideState);
  });

  // Collects every slide's current state and re-renders images+PSDs on the server.
  async function saveEdits() {
    syncActiveSlideDom();

    const slidesPayload = slideStates.map((slideState, slideIndex) => {
      const edits = {};
      const positions = {};
      const fonts = {};
      const newLayers = [];

      slideState.layerStates.forEach((state) => {
        if (state.isNew) {
          newLayers.push({
            name: state.name,
            text: state.text,
            left: state.left,
            top: state.top,
            fontSize: state.fontSize,
            bold: state.bold,
            color: state.color,
            fontFamily: state.fontFamily,
          });
        } else {
          edits[state.name] = state.text;
          positions[state.name] = { left: state.left, top: state.top, fontSize: state.fontSize };
          fonts[state.name] = state.fontFamily;
        }
      });

      const stickerPositions = {};
      slideState.stickerStates.forEach((s) => {
        stickerPositions[s.name] = { left: s.left, top: s.top };
      });

      return {
        slideIndex,
        edits,
        positions,
        stickerPositions,
        fonts,
        newLayers,
        deletedLayers: [...slideState.deletedNames],
      };
    });

    const res = await fetch("/api/digest/edit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ runId: metadata.runId, slides: slidesPayload }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || "Save failed");
    data.metadata.runId = data.runId;
    return data.metadata;
  }

  const saveBtn = document.getElementById("g-editor-save");
  saveBtn.addEventListener("click", async () => {
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving…";
    try {
      const updated = await saveEdits();
      renderDigestResult(updated);
      loadDigestHistory();
    } catch (err) {
      saveBtn.disabled = false;
      saveBtn.textContent = "💾 Save";
      alert("Save failed: " + err.message);
    }
  });

  const regenerateLogoBtn = document.getElementById("g-regenerate-logo");
  regenerateLogoBtn?.addEventListener("click", async () => {
    const promptInput = document.getElementById("g-logo-prompt");
    regenerateLogoBtn.disabled = true;
    regenerateLogoBtn.textContent = "Generating AI logo…";
    try {
      const saved = await saveEdits();
      const res = await fetch("/api/digest/regenerate-mascot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runId: saved.runId, prompt: promptInput.value.trim() }),
      });
      const responseText = await res.text();
      let data;
      try {
        data = JSON.parse(responseText);
      } catch {
        if (res.status === 404 || responseText.trimStart().startsWith("<!DOCTYPE")) {
          throw new Error("The dashboard backend is still running the old code. Restart dashboard, then try again.");
        }
        throw new Error(`Server returned a non-JSON response (${res.status}).`);
      }
      if (!res.ok) throw new Error(data.message || "AI logo generation failed");
      data.metadata.runId = data.runId;
      renderDigestResult(data.metadata);
      loadDigestHistory();
    } catch (err) {
      regenerateLogoBtn.disabled = false;
      regenerateLogoBtn.textContent = "✨ Regenerate AI Logo";
      alert("AI logo generation failed: " + err.message);
    }
  });

  wirePublishButton(metadata, saveEdits);
}

gGenerateBtn.addEventListener("click", () => {
  gGenerateBtn.disabled = true;
  gGenerateBtn.textContent = "Generating…";
  gLogCard.hidden = false;
  gLog.innerHTML = "";
  gErrorCard.hidden = true;
  gResultCard.hidden = true;

  const topic = document.getElementById("g-topic").value.trim();
  const params = new URLSearchParams(topic ? { topic } : {});
  const es = new EventSource(`/api/digest/stream?${params.toString()}`);

  es.addEventListener("log", (e) => {
    const { line, stream } = JSON.parse(e.data);
    appendLog(gLog, line, stream);
  });

  es.addEventListener("done", (e) => {
    const { runId, metadata } = JSON.parse(e.data);
    metadata.runId = runId;
    renderDigestResult(metadata);
    loadDigestHistory();
    cleanup();
  });

  es.addEventListener("error", (e) => {
    let message = "Generation failed.";
    try {
      message = JSON.parse(e.data).message;
    } catch {}
    gErrorText.textContent = message;
    gErrorCard.hidden = false;
    cleanup();
  });

  function cleanup() {
    es.close();
    gGenerateBtn.disabled = false;
    gGenerateBtn.textContent = "Generate Today's Digest";
  }
});

async function loadDigestHistory() {
  const el = document.getElementById("g-history");
  const res = await fetch("/api/digest/history");
  const runs = await res.json();

  const withImages = runs.filter((r) => r.metadata.imagePath);

  if (withImages.length === 0) {
    el.innerHTML = `<p class="history-empty">No runs yet.</p>`;
    return;
  }

  el.innerHTML = withImages
    .map(
      (r) => `
      <div class="history-item" data-run="${r.runId}">
        <img src="${r.metadata.imagePath}?v=${Date.now()}" />
        <div class="cap">${escapeHtml(r.metadata.topic ? `${r.metadata.topic} · ${r.metadata.dateLabel}` : r.metadata.dateLabel ?? r.runId)}</div>
      </div>`
    )
    .join("");

  el.querySelectorAll(".history-item").forEach((item, i) => {
    item.addEventListener("click", () => {
      withImages[i].metadata.runId = withImages[i].runId;
      renderDigestResult(withImages[i].metadata);
      gResultCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });
}

loadDesignHistory();
loadDigestHistory();
