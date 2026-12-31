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

  async function onFile(file) {
    const magic = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (magic[0] !== 0x50 || magic[1] !== 0x4b) {
      render('게임 파일이 아닙니다. .zip 파일을 압축을 풀지 말고 그대로 선택하세요.', true);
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

  startBtn.addEventListener('click', async () => {
    startBtn.disabled = true;
    $('launcher').hidden = true;
    $('ContextContainer').style.display = 'block';
    window.gameZipURL = URL.createObjectURL(pack.blob);
    try {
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
