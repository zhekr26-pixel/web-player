/* Loads a game pack from the device, keeps it in IndexedDB, and starts the Ren'Py engine with it.
 * The pack never leaves the device. */
(function () {
  const $ = (id) => document.getElementById(id);
  const info = $('info'), startBtn = $('start'), pickBtn = $('pick'), removeBtn = $('remove'), fileInput = $('file');

  let pack = null;   // { name, blob }

  function say(text, isError) {
    info.textContent = text;
    info.classList.toggle('error', !!isError);
  }

  /* ---- Pack storage ---- */

  function openDB() {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open('game-pack', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('pack');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }

  async function withStore(mode, fn) {
    const db = await openDB();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('pack', mode);
        const req = fn(tx.objectStore('pack'));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = tx.onabort = () => reject(tx.error || new Error('저장소 오류'));
      });
    } finally {
      db.close();
    }
  }

  const loadPack = () => withStore('readonly', (s) => s.get('current'));
  const savePack = (p) => withStore('readwrite', (s) => s.put(p, 'current'));
  const deletePack = () => withStore('readwrite', (s) => s.delete('current'));

  /* ---- Launcher screen ---- */

  function render(message, isError) {
    startBtn.hidden = removeBtn.hidden = !pack;
    pickBtn.hidden = false;
    pickBtn.textContent = pack ? '다른 게임 파일 선택' : '게임 파일 선택';
    pickBtn.classList.toggle('main', !pack);
    if (message) say(message, isError);
    else if (pack) say(pack.name + ' (' + Math.round(pack.blob.size / 1e6) + 'MB)');
    else say('이 기기에 저장한 게임 파일(.zip)을 선택하세요. 처음 한 번만 하면 됩니다.');
  }

  // True if the zip's directory lists main.py at its root, which the engine starts from.
  async function isGamePack(file) {
    if (file.size < 22) return false;
    const end = new DataView(await file.slice(-22).arrayBuffer());
    if (end.getUint32(0, true) !== 0x06054b50) return false;
    const size = end.getUint32(12, true), offset = end.getUint32(16, true);
    const dir = new DataView(await file.slice(offset, offset + size).arrayBuffer());
    for (let p = 0; p + 46 <= dir.byteLength && dir.getUint32(p, true) === 0x02014b50;) {
      const n = dir.getUint16(p + 28, true);
      if (n === 7 && new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, n)) === 'main.py') return true;
      p += 46 + n + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
    }
    return false;
  }

  async function onFile(file) {
    if (!await isGamePack(file)) {
      render('"' + file.name + '"은(는) iPad용 게임 파일이 아닙니다. 이름이 "-ipad.zip"으로 끝나는 파일을 압축을 풀지 말고 선택하세요.', true);
      return;
    }

    startBtn.disabled = pickBtn.disabled = removeBtn.disabled = true;
    say('기기에 저장하는 중…');
    const candidate = { name: file.name, blob: file };
    try {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      await savePack(candidate);
      pack = await loadPack();
      render();
    } catch (e) {
      // Still playable from the picked file, just not remembered.
      console.error(e);
      pack = candidate;
      render('기기에 저장하지 못했습니다(' + (e && e.message) + '). 지금은 시작할 수 있지만 다음에 다시 선택해야 합니다.', true);
    } finally {
      startBtn.disabled = pickBtn.disabled = removeBtn.disabled = false;
    }
  }

  pickBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const f = fileInput.files[0];
    fileInput.value = '';
    if (f) onFile(f).catch((e) => render('파일을 읽지 못했습니다: ' + e.message, true));
  });

  removeBtn.addEventListener('click', async () => {
    if (!confirm('저장된 게임 파일을 지울까요? 세이브는 남아 있습니다.')) return;
    try {
      await deletePack();
      pack = null;
      render();
    } catch (e) {
      render('지우지 못했습니다: ' + e.message, true);
    }
  });

  /* ---- Engine start ---- */

  function addScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error(src + ' 로드 실패'));
      document.body.appendChild(s);
    });
  }

  // Called by zz_ipad_player.rpy. Ren'Py appends "/<file name>", which lands in the
  // fragment and is ignored, so the URL always points at the bundled movie.
  window.playerVideoBase = function () {
    try {
      const name = FS.readdir('/ipad_media').find((n) => n.endsWith('.mp4'));
      const data = FS.readFile('/ipad_media/' + name);
      return URL.createObjectURL(new Blob([data], { type: 'video/mp4' })) + '#';
    } catch (e) {
      console.error('Bundled movie not found', e);
      return './game';
    }
  };

  /* ---- Silence in the background ---- */

  // The engine turns its sound back on by itself, so resume() is refused while hidden.
  const audioContexts = [];

  for (const name of ['AudioContext', 'webkitAudioContext']) {
    const Native = window[name];
    if (!Native) continue;
    window[name] = class extends Native {
      constructor(...args) {
        super(...args);
        audioContexts.push(this);
        if (document.hidden) this.suspend().catch(() => {});
      }
      resume() {
        return document.hidden ? Promise.resolve() : super.resume();
      }
    };
  }

  function silence() {
    for (const c of audioContexts) c.suspend().catch(() => {});
    for (const v of document.querySelectorAll('video')) v.pause();
  }

  function unsilence() {
    for (const c of audioContexts) if (c.state !== 'running') c.resume().catch(() => {});
    // The engine removes a video once it is done with it. iPadOS may have paused this one first.
    for (const v of document.querySelectorAll('video')) if (v.paused && !v.ended) v.play().catch(() => {});
  }

  document.addEventListener('visibilitychange', () => document.hidden ? silence() : unsilence());
  window.addEventListener('pagehide', silence);
  window.addEventListener('pageshow', () => { if (!document.hidden) unsilence(); });

  // iPadOS may only allow sound again after a touch.
  for (const type of ['touchend', 'click']) {
    window.addEventListener(type, () => {
      if (audioContexts.some((c) => c.state !== 'running')) unsilence();
    }, true);
  }

  /* ---- Screen fill ---- */

  const canvas = $('canvas');
  const MAX_FILL = 480 / 358;   // Keeps the middle 358 of 480 columns visible.
  let filling = false, resizeTimer = null;

  function applyFill() {
    const k = filling ? Math.min(canvas.clientHeight / (canvas.clientWidth * 9 / 16), MAX_FILL) : 1;
    canvas.style.transform = k > 1 ? 'scale(' + k + ')' : '';
  }

  // Called by fill.rpy: true in the story, false in menus.
  window.playerFill = function (on) {
    if (on === filling) return;
    filling = on;
    $('ContextContainer').classList.toggle('story', on);
    applyFill();
  };

  // The engine measures the canvas when the window resizes, so it must not be scaled then.
  window.addEventListener('resize', () => {
    canvas.style.transform = '';
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(applyFill, 400);
  }, true);

  /* ---- Menu button ---- */

  const menuBox = $('ContextContainer'), menu = $('ContextMenu'), hint = $('menuHint');

  function closeMenu() {
    menu.style.display = 'none';
    menuBox.classList.remove('shown');
  }

  // Same as pressing the key the game has bound to this event.
  const sendEvent = (name) => window.renpy_exec('renpy.queue_event("' + name + '")');

  async function showAuto() {
    $('mAuto').classList.toggle('on', !!await window.renpy_get('_preferences.afm_enable'));
  }

  menuBox.addEventListener('click', (e) => {
    // renpy-pre.js opens and closes the menu, but leaves the backdrop up after a link is used.
    if (e.target === menuBox || e.target.tagName === 'A' && e.target.id !== 'ContextButton') closeMenu();
    if (e.target.id === 'ContextButton') {
      hint.textContent = '';
      showAuto().catch(console.error);
    }
  });

  // Stays open, so several lines can be rewound in a row.
  $('mBack').addEventListener('click', () => sendEvent('rollback'));

  $('mSkip').addEventListener('click', async () => {
    const place = () => window.renpy_get('str(renpy.get_filename_line())');
    closeMenu();
    const started = Date.now();
    const before = await place();
    await sendEvent('toggle_skip');
    await new Promise((r) => setTimeout(r, 300));
    // Skipping can be over already, having stopped at a choice or an unread line.
    if (await window.renpy_get('config.skipping') || await place() !== before) return;
    if (Date.now() - started > 1500) return;   // Too late to be about this tap.
    menu.style.display = 'block';
    menuBox.classList.add('shown');
    hint.textContent = '지금은 넘길 대사가 없습니다. 읽지 않은 대사도 넘기려면 설정에서 "읽지 않은 지문"을 켜세요.';
  });

  $('mAuto').addEventListener('click', () => {
    closeMenu();
    sendEvent('toggle_afm');
  });

  $('mGame').addEventListener('click', () => {
    closeMenu();
    sendEvent('game_menu');
  });

  // Runs before the engine unpacks the game into the same folder.
  function addPatch(text) {
    window.Module = window.Module || {};
    (Module.preRun = Module.preRun || []).push(() => {
      FS.mkdirTree('/game');
      FS.writeFile('/game/zzz_player_fill.rpy', text);
    });
  }

  startBtn.addEventListener('click', async () => {
    startBtn.disabled = true;
    $('launcher').hidden = true;
    $('ContextContainer').style.display = 'block';
    window.gameZipURL = URL.createObjectURL(pack.blob);
    try {
      const patch = await fetch('fill.rpy');
      if (!patch.ok) throw new Error('fill.rpy ' + patch.status);
      addPatch(await patch.text());
      await addScript('renpy-pre.js');
      await addScript('renpy.js');
    } catch (e) {
      $('launcher').hidden = false;
      startBtn.disabled = false;
      render('엔진을 불러오지 못했습니다: ' + e.message, true);
    }
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('service-worker.js').catch((e) => console.warn('Offline mode unavailable', e));
  }

  loadPack().then((p) => { pack = p || null; render(); })
    .catch((e) => render('기기 저장소를 열 수 없습니다: ' + (e && e.message), true));
})();
