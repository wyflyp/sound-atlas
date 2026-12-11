/* 声音地图册 · 纯前端。全程本机分析，音频不出设备。 */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  var views = {
    home: $('#view-home'), demo: $('#view-demo'), record: $('#view-record'),
    analyze: $('#view-analyze'), item: $('#view-item'), atlas: $('#view-atlas')
  };
  function show(name) {
    Object.keys(views).forEach(function (k) { views[k].hidden = (k !== name); });
    window.scrollTo(0, 0);
  }

  var PRESETS = [
    { id: 'market', name: '清晨菜市场', when: '示例 · 06:40', file: 'assets/preset-market.wav',
      note: '人声密集、金属碰撞多，起伏不规则' },
    { id: 'rain', name: '雨天的窗边', when: '示例 · 15:10', file: 'assets/preset-rain.wav',
      note: '高频雨点密而稳，低频几乎没有' },
    { id: 'metro', name: '深夜末班车', when: '示例 · 23:48', file: 'assets/preset-metro.wav',
      note: '低频轰鸣为主，轨道接缝每隔一点撞一次' }
  ];

  var BANDS = [
    { lo: 20, hi: 120, name: '极低', hint: '轰鸣 / 空调 / 车流底' },
    { lo: 120, hi: 400, name: '低', hint: '男声基频 / 脚步 / 引擎' },
    { lo: 400, hi: 1200, name: '中低', hint: '人声主体 / 关门' },
    { lo: 1200, hi: 3000, name: '中高', hint: '人声齿音 / 鸟叫 / 喇叭' },
    { lo: 3000, hi: 6500, name: '高', hint: '雨点 / 摩擦 / 提示音' },
    { lo: 6500, hi: 12000, name: '极高', hint: '细碎高频 / 沙声' }
  ];
  var BAND_COLORS = ['#2b2926', '#4a4238', '#6e675c', '#8a6a4e', '#b4432e', '#d8734f'];

  // ============ FFT（迭代 radix-2）============
  function fft(re, im) {
    var n = re.length, i, j, k;
    for (i = 1, j = 0; i < n; i++) {
      k = n >> 1;
      while (j & k) { j ^= k; k >>= 1; }
      j |= k;
      if (i < j) { var tr = re[i]; re[i] = re[j]; re[j] = tr; var ti = im[i]; im[i] = im[j]; im[j] = ti; }
    }
    for (var len = 2; len <= n; len <<= 1) {
      var ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (i = 0; i < n; i += len) {
        var cr = 1, ci = 0;
        for (k = 0; k < len / 2; k++) {
          var ur = re[i + k], ui = im[i + k];
          var vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
          var vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
          re[i + k] = ur + vr; im[i + k] = ui + vi;
          re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
          var ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
        }
      }
    }
  }

  // ============ 分析 ============
  // 输出：6 个对数频段的能量矩阵（按时间）+ 频谱质心 + 响度包络 + 瞬态密度 + 主周期
  function analyze(x, sr) {
    var N = 2048, hop = 1024;
    var frames = Math.max(1, Math.floor((x.length - N) / hop) + 1);
    var win = new Float32Array(N);
    for (var i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
    var re = new Float64Array(N), im = new Float64Array(N);
    var freq = new Float64Array(N / 2 + 1);
    for (i = 0; i <= N / 2; i++) freq[i] = i * sr / N;

    var bands = BANDS.map(function () { return []; });
    var centroid = [], rms = [];
    var nf = x.length / sr;

    for (var f = 0; f < frames; f++) {
      var off = f * hop;
      for (i = 0; i < N; i++) { re[i] = (x[off + i] || 0) * win[i]; im[i] = 0; }
      fft(re, im);
      var acc = 0, num = 0, energy = new Float64Array(BANDS.length);
      for (i = 1; i <= N / 2; i++) {
        var m = re[i] * re[i] + im[i] * im[i];
        acc += m; num += m * freq[i];
        var fq = freq[i];
        for (var b = 0; b < BANDS.length; b++) {
          if (fq >= BANDS[b].lo && fq < BANDS[b].hi) { energy[b] += m; break; }
        }
      }
      var tot = 0;
      for (b = 0; b < BANDS.length; b++) tot += energy[b];
      for (b = 0; b < BANDS.length; b++) bands[b].push(tot > 0 ? energy[b] / tot : 0);
      centroid.push(acc > 0 ? num / acc : 0);
      var s = 0;
      for (i = 0; i < N; i++) s += (x[off + i] || 0) * (x[off + i] || 0);
      rms.push(Math.sqrt(s / N));
    }

    // 频段矩阵按显示帧数重采样
    var COLS = 140;
    var grid = BANDS.map(function () { return new Array(COLS).fill(0); });
    for (b = 0; b < BANDS.length; b++) {
      for (i = 0; i < COLS; i++) {
        var a = Math.floor(i * bands[b].length / COLS), z = Math.max(a + 1, Math.floor((i + 1) * bands[b].length / COLS));
        var v = 0; for (var k = a; k < z && k < bands[b].length; k++) v += bands[b][k];
        grid[b][i] = v / (z - a);
      }
    }
    // 每列归一化：让"这一段里谁占主导"看得见，而不是被整体音量压平
    for (i = 0; i < COLS; i++) {
      var col = 0; for (b = 0; b < BANDS.length; b++) col += grid[b][i];
      if (col > 0) for (b = 0; b < BANDS.length; b++) grid[b][i] /= col;
    }

    var env = grid[0].map(function (_, i) {
      var a = Math.floor(i * rms.length / COLS), z = Math.max(a + 1, Math.floor((i + 1) * rms.length / COLS));
      var v = 0; for (k = a; k < z && k < rms.length; k++) v += rms[k];
      return v / (z - a);
    });
    var emax = Math.max.apply(null, env) || 1;
    env = env.map(function (v) { return v / emax; });

    // 瞬态：包络上"明显的一次动静"——高于均值+1σ 的局部峰，按每秒次数计
    var rmean = rms.reduce(function (a, v) { return a + v; }, 0) / rms.length;
    var rstd = Math.sqrt(rms.reduce(function (a, v) { return a + (v - rmean) * (v - rmean); }, 0) / rms.length);
    var thr = rmean + rstd, events = 0;
    for (i = 1; i < rms.length - 1; i++) {
      if (rms[i] > thr && rms[i] >= rms[i - 1] && rms[i] > rms[i + 1]) events++;
    }
    var transient = events / Math.max(1, nf);

    var mean = rmean;
    var dyn = rstd / (rmean || 1);
    var cent = centroid.reduce(function (a, v) { return a + v; }, 0) / centroid.length;

    var period = detectPeriod(env, nf / COLS);
    var share = grid.map(function (row) { return row.reduce(function (a, v) { return a + v; }, 0) / row.length; });

    return {
      duration: nf, grid: grid, env: env,
      centroid: cent, transient: transient, dynamics: dyn, period: period, share: share
    };
  }

  // 包络自相关找主周期：能抓出"每隔 1.15 秒一次轨道接缝"这类规律
  function detectPeriod(env, frameSec) {
    var n = env.length, mean = 0, i;
    for (i = 0; i < n; i++) mean += env[i];
    mean /= n;
    var d = env.map(function (v) { return v - mean; });
    var best = 0, bestLag = 0;
    var lo = Math.max(2, Math.round(0.35 / frameSec)), hi = Math.min(n - 1, Math.round(4.0 / frameSec));
    for (var lag = lo; lag <= hi; lag++) {
      var s = 0;
      for (i = 0; i + lag < n; i++) s += d[i] * d[i + lag];
      s /= (n - lag);
      if (s > best) { best = s; bestLag = lag; }
    }
    if (!bestLag || best <= 0) return 0;
    // 只有自相关峰确实突出（>0.35）才认周期，否则宁可说"无明显规律"——
    // 报一个假周期比漏掉一个真周期更伤信任。
    var denom = 0;
    for (i = 0; i < n; i++) denom += d[i] * d[i];
    return (best / (denom / n)) > 0.35 ? bestLag * frameSec : 0;
  }

  // 从指标反推"这是什么地方"——规则可见，不装神棍
  function guess(m) {
    var s = m.share, low = s[0] + s[1], mid = s[2] + s[3], high = s[4] + s[5];
    var why = [], label = '';
    if (high > 0.55 && m.dynamics < 0.3) {
      label = '高频密集而平稳，低频几乎没有';
      why.push('高+极高频段占 ' + Math.round(high * 100) + '%');
      why.push('响度起伏只有 ' + m.dynamics.toFixed(2) + '（一直在响，没有大动静）');
      return { label: label + ' —— 像雨、水，或风穿过细缝', why: why };
    }
    if (low > 0.5 && m.period > 0.4) {
      label = '低频轰鸣为主，且每隔 ' + m.period.toFixed(2) + ' 秒规律地撞一下';
      why.push('极低+低频段占 ' + Math.round(low * 100) + '%');
      why.push('包络自相关在 ' + m.period.toFixed(2) + ' 秒处有明显峰');
      return { label: label + ' —— 像轨道、车厢或大型机械', why: why };
    }
    if (mid > 0.4 && m.transient >= 1.2) {
      label = '中频为主，每秒 ' + m.transient.toFixed(1) + ' 次明显动静';
      why.push('中低+中高频段占 ' + Math.round(mid * 100) + '%');
      why.push('瞬态事件 ' + m.transient.toFixed(1) + ' 次/秒（说话、碰撞、脚步都算）');
      return { label: label + ' —— 像有人在活动的场所：市集、车站、办公室', why: why };
    }
    if (m.dynamics > 0.5) {
      label = '整体安静，但偶尔有明显事件';
      why.push('响度变化系数 ' + m.dynamics.toFixed(2) + '，说明动静差别大');
      why.push('瞬态事件只有 ' + m.transient.toFixed(1) + ' 次/秒');
      if (m.period > 0.4) why.push('并且每隔 ' + m.period.toFixed(2) + ' 秒重复一次');
      return { label: label + ' —— 像走廊、深夜的路，或等什么的间隙', why: why };
    }
    label = '频段分布均匀、没有明显规律';
    why.push('频谱质心 ' + Math.round(m.centroid) + ' Hz');
    why.push('瞬态事件 ' + m.transient.toFixed(1) + ' 次/秒');
    return { label: label + ' —— 一段没有主角的环境底噪', why: why };
  }

  // ============ 画一条声音 ============
  function drawStrip(cv, m, opts) {
    var ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
    var pad = opts.compact ? 0 : 12;
    var rows = BANDS.length;
    // 响度包络单独占底部一条，和频段条共用同一时间轴。
    // 早先把它挤在右侧 62px 里，出来像一团噪点，既读不出"什么时候响过"，
    // 也盖住了热力条右端——而"什么时候响"恰恰是这本册子要回答的问题。
    var envH = opts.compact ? 22 : 46, gap = opts.compact ? 5 : 9;
    var gridH = H - pad * 2 - envH - gap;
    var rowH = gridH / rows;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#EDE8E0'; ctx.fillRect(0, 0, W, H);
    var cols = m.grid[0].length, cw = (W - pad * 2) / cols;
    for (var b = 0; b < rows; b++) {
      for (var i = 0; i < cols; i++) {
        var v = m.grid[b][i];
        ctx.fillStyle = BAND_COLORS[b];
        ctx.globalAlpha = 0.10 + 0.90 * Math.pow(v, 0.85);
        ctx.fillRect(pad + i * cw, pad + b * rowH, cw + 0.6, rowH - 1);
      }
    }
    ctx.globalAlpha = 1;
    if (!opts.compact) {
      ctx.fillStyle = '#2b2926'; ctx.font = '12px ui-sans-serif, system-ui';
      for (b = 0; b < rows; b++) ctx.fillText(BANDS[b].name, 2, pad + b * rowH + rowH * 0.72);
    }
    var eTop = pad + gridH + gap, eBase = eTop + envH;
    ctx.strokeStyle = '#D8D2C6'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(pad, eBase - 0.5); ctx.lineTo(W - pad, eBase - 0.5); ctx.stroke();
    ctx.strokeStyle = '#B4432E'; ctx.lineWidth = opts.compact ? 1 : 1.4;
    ctx.beginPath();
    for (i = 0; i < m.env.length; i++) {
      var y = eBase - 1 - m.env[i] * (envH - 3);
      var x = pad + (m.env.length > 1 ? i / (m.env.length - 1) : 0) * (W - pad * 2);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke();
    if (!opts.compact) {
      ctx.fillStyle = '#6e675c'; ctx.font = '12px ui-sans-serif, system-ui';
      ctx.fillText('响度', W - pad - 26, eTop + 12);
    }
    return cv;
  }

  // ============ 本机存储（IndexedDB，音频不出设备）============
  var dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      var r = indexedDB.open('sound-atlas', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('entries', { keyPath: 'id' }); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return dbp;
  }
  function idbPut(rec) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction('entries', 'readwrite');
        t.objectStore('entries').put(rec); t.oncomplete = res; t.onerror = function () { rej(t.error); };
      });
    });
  }
  function idbAll() {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var q = d.transaction('entries').objectStore('entries').getAll();
        q.onsuccess = function () { res(q.result || []); }; q.onerror = function () { rej(q.error); };
      });
    });
  }
  function idbDel(id) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction('entries', 'readwrite');
        t.objectStore('entries').delete(id); t.oncomplete = res; t.onerror = function () { rej(t.error); };
      });
    });
  }

  function blobToWavBase64(blob) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () { res(String(fr.result).split(',')[1]); };
      fr.onerror = function () { rej(fr.error); };
      fr.readAsDataURL(blob);
    });
  }

  var ctx = null;
  function audioCtx() { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); return ctx; }
  function decode(blobOrBuf) {
    return (blobOrBuf instanceof Blob ? blobOrBuf.arrayBuffer() : Promise.resolve(blobOrBuf))
      .then(function (ab) {
        return new Promise(function (res, rej) {
          var c = audioCtx();
          if (c.state === 'suspended') c.resume();
          var p = c.decodeAudioData(ab.slice(0), res, rej);
          if (p && p.then) p.then(res, rej);
        });
      });
  }
  function toMono(buf) {
    var n = buf.length, out = new Float32Array(n), ch = buf.numberOfChannels, c;
    for (c = 0; c < ch; c++) { var d = buf.getChannelData(c); for (var i = 0; i < n; i++) out[i] += d[i] / ch; }
    return out;
  }

  var playing = null;
  function play(buf) {
    var c = audioCtx();
    if (playing) { try { playing.stop(); } catch (e) {} }
    var s = c.createBufferSource(); s.buffer = buf; s.connect(c.destination); s.start(); playing = s;
    s.onended = function () { if (playing === s) playing = null; };
  }

  // ============ 示例 ============
  var presetBuffers = {};
  function renderPresets() {
    var box = $('#preset-list'); box.innerHTML = '';
    PRESETS.forEach(function (p) {
      var el = document.createElement('div'); el.className = 'preset';
      el.innerHTML = '<p class="preset-name">' + p.name + '<small>' + p.when + '</small></p>' +
        '<p class="preset-note">' + p.note + '</p>' +
        '<div class="preset-acts"><button class="btn-mini" data-play="' + p.id + '">▶ 试听</button>' +
        '<button class="btn-mini" data-analyze="' + p.id + '">分析这条</button></div>';
      box.appendChild(el);
    });
  }

  function loadPreset(p) {
    if (presetBuffers[p.id]) return Promise.resolve(presetBuffers[p.id]);
    return fetch(p.file).then(function (r) {
      if (!r.ok) throw new Error('示例音频载入失败 ' + r.status);
      return r.arrayBuffer();
    }).then(decode).then(function (buf) { presetBuffers[p.id] = buf; return buf; });
  }

  // ============ 流程 ============
  var current = null;   // 正在看的那条
  var entries = [];

  function runAnalyze(buffer, meta) {
    show('analyze');
    var fill = $('#analyze-fill'), step = $('#analyze-step'), pct = 0;
    var steps = ['解码音频…', '切分频谱（2048 点 / 每 23 毫秒）…', '统计 6 个频段随时间的占比…', '找响度起伏与重复周期…', '归纳这个地方的声音性格…'];
    var si = 0;
    var tick = setInterval(function () {
      pct = Math.min(96, pct + 9); si = Math.min(steps.length - 1, si + 1);
      fill.style.width = pct + '%'; step.textContent = steps[si];
    }, 170);
    return new Promise(function (res) { setTimeout(res, 60); }).then(function () {
      var m = analyze(toMono(buffer), buffer.sampleRate);
      return { buffer: buffer, metrics: m, meta: meta };
    }).then(function (r) {
      clearInterval(tick); fill.style.width = '100%';
      return new Promise(function (res) { setTimeout(function () { res(r); }, 240); });
    });
  }

  function present(r) {
    current = r;
    var m = r.metrics, g = guess(m);
    $('#item-title').textContent = r.meta.name || '这条声音';
    $('#item-name').textContent = (r.meta.name || '未命名') + ' · ' + (r.meta.when || '') + ' · ' + m.duration.toFixed(1) + ' 秒';
    drawStrip($('#item-strip'), m, { compact: false });
    $('#item-traits').innerHTML = [
      ['频谱质心', Math.round(m.centroid) + ' Hz'],
      ['低频占比', Math.round((m.share[0] + m.share[1]) * 100) + '%'],
      ['高频占比', Math.round((m.share[4] + m.share[5]) * 100) + '%'],
      ['明显动静', m.transient.toFixed(1) + ' 次/秒'],
      ['响度起伏', m.dynamics.toFixed(2)],
      ['主周期', m.period ? m.period.toFixed(2) + ' 秒' : '无明显规律']
    ].map(function (t) { return '<p><b>' + t[1] + '</b><small>' + t[0] + '</small></p>'; }).join('');
    $('#item-guess').textContent = '听起来像：' + g.label;
    $('#item-why').textContent = '依据 · ' + g.why.join(' ｜ ');
    $('#item-src').textContent = r.meta.preset ? '合成示例 · 非真实录音' : '你录的真实声音 · 仅存本机，未上传';
    show('item');
  }

  function keep(r) {
    var id = 'e' + Date.now();
    return Promise.resolve().then(function () {
      if (r.meta.preset) {
        // 同一段示例重复点按不该在地图册里堆成好几种"菜市场"
        var dup = entries.filter(function (x) { return x.preset && x.file === r.meta.file; })[0];
        if (dup) return dup;
        return wavBase64(r.buffer).then(function (b64) {
          return { id: id, name: r.meta.name, when: r.meta.when, preset: true, file: r.meta.file, metrics: r.metrics, wav: b64 };
        });
      }
      return { id: id, name: r.meta.name, when: r.meta.when, preset: false, metrics: r.metrics, wav: r.meta.wav };
    }).then(function (rec) {
      return idbPut(rec).then(function () { return rec; });
    }).then(function (rec) {
      if (!entries.some(function (x) { return x.id === rec.id; })) entries.push(rec);
      return rec;
    });
  }

  // 把 AudioBuffer 编码成 16kHz 单声道 16bit WAV，体积约为原始的一半以下
  function wavBase64(buffer) {
    var sr = 16000, x = resample(toMono(buffer), buffer.sampleRate, sr);
    var n = x.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    function str(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, n * 2, true);
    var peak = 0, i;
    for (i = 0; i < n; i++) peak = Math.max(peak, Math.abs(x[i]));
    var k = peak > 0 ? 0.9 / peak : 1;
    for (i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(x[i] * k * 32767))), true);
    var bytes = new Uint8Array(buf), bin = '';
    for (i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return Promise.resolve(btoa(bin));
  }
  function resample(x, from, to) {
    if (from === to) return x;
    var out = new Float32Array(Math.floor(x.length * to / from));
    for (var i = 0; i < out.length; i++) {
      var p = i * from / to, a = Math.floor(p), f = p - a;
      out[i] = (x[a] || 0) * (1 - f) + (x[a + 1] || 0) * f;
    }
    return out;
  }
  function b64ToArrayBuffer(b64) {
    var bin = atob(b64), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u.buffer;
  }
  function entryBuffer(e) {
    if (e._buf) return Promise.resolve(e._buf);
    var src = e.wav ? b64ToArrayBuffer(e.wav) : fetch(e.file).then(function (r) { return r.arrayBuffer(); });
    return Promise.resolve(src).then(decode).then(function (b) { e._buf = b; return b; });
  }

  // ============ 地图册 ============
  function renderAtlas() {
    var box = $('#atlas-list'); box.innerHTML = '';
    var sorted = entries.slice().sort(function (a, b) { return a.when.localeCompare(b.when); });
    if (!sorted.length) {
      box.innerHTML = '<p class="atlas-empty">还没有条目。先录一条，或从示例里挑三段进来。</p>';
      $('#atlas-lead').hidden = true;
    } else { $('#atlas-lead').hidden = false; }
    sorted.forEach(function (e, i) {
      var el = document.createElement('div'); el.className = 'atlas-row';
      var cv = document.createElement('canvas'); cv.width = 620; cv.height = 112;
      drawStrip(cv, e.metrics, { compact: true });
      el.appendChild(cv);
      var info = document.createElement('div'); info.className = 'atlas-info';
      info.innerHTML = '<p class="atlas-name">' + (e.name || '未命名') + '</p><p class="atlas-when">' + (e.when || '') +
        (e.preset ? '<span class="tag-syn">合成示例</span>' : '') + '</p>';
      var acts = document.createElement('div'); acts.className = 'atlas-acts';
      acts.innerHTML = '<button class="btn-mini" data-play-id="' + e.id + '">▶</button>' +
        '<button class="btn-mini btn-del" data-del-id="' + e.id + '">移除</button>';
      el.appendChild(info); el.appendChild(acts);
      box.appendChild(el);
    });
  }

  function exportLongImage() {
    if (!entries.length) { note('地图册还是空的，先收进一条声音。'); return; }
    var W = 1080, rowH = 232, head = 240, foot = 150;
    var sorted = entries.slice().sort(function (a, b) { return a.when.localeCompare(b.when); });
    var H = head + sorted.length * rowH + foot;
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var c = cv.getContext('2d');
    c.fillStyle = '#EDE8E0'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#2b2926';
    c.font = '600 44px ui-serif, "Songti SC", serif';
    c.fillText('声音地图册', 60, 96);
    c.font = '22px ui-sans-serif, system-ui'; c.fillStyle = '#6e675c';
    c.fillText(sorted.length + ' 条声音 · ' + new Date().toLocaleDateString('zh-CN') + ' · 全部在本机分析，未上传', 60, 138);
    c.strokeStyle = '#2b2926'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(60, 170); c.lineTo(W - 60, 170); c.stroke();
    // 图例：长图是单独发出去的，没有人在旁边解释颜色代表什么，所以它必须自带说明。
    c.font = '17px ui-sans-serif, system-ui'; c.fillStyle = '#6e675c';
    c.fillText('色带自上而下：极低 → 极高（20Hz–12kHz）。一格越实，代表那一刻这个频段占的份额越大。', 60, 200);
    c.fillText('底部红线：响度包络，和色带共用同一条时间轴。', 60, 224);

    var x0 = 60, stripW = W - 120, axisX = 34;
    c.strokeStyle = '#B4432E'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(axisX, head - 10); c.lineTo(axisX, H - foot + 10); c.stroke();

    sorted.forEach(function (e, i) {
      var y = head + i * rowH;
      c.fillStyle = '#B4432E';
      c.beginPath(); c.arc(axisX, y + rowH / 2 - 14, 6, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#2b2926'; c.font = '600 28px ui-sans-serif, system-ui';
      c.fillText(e.name || '未命名', x0 + 20, y + 34);
      c.fillStyle = '#6e675c'; c.font = '18px ui-sans-serif, system-ui';
      c.fillText((e.when || '') + ' · ' + e.metrics.duration.toFixed(1) + ' 秒' + (e.preset ? ' · 合成示例' : ''), x0 + 20, y + 62);
      var sub = document.createElement('canvas'); sub.width = stripW - 40; sub.height = 112;
      drawStrip(sub, e.metrics, { compact: true });
      c.drawImage(sub, x0 + 20, y + 76);
      var g = guess(e.metrics);
      c.fillStyle = '#4a4238'; c.font = '18px ui-sans-serif, system-ui';
      c.fillText('听起来像：' + g.label, x0 + 20, y + rowH - 22);
      c.strokeStyle = '#d8d2c6'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(x0, y + rowH - 8); c.lineTo(W - x0, y + rowH - 8); c.stroke();
    });

    c.fillStyle = '#6e675c'; c.font = '18px ui-sans-serif, system-ui';
    c.fillText('每一条都是你在某个地方待过的证据。', 60, H - 60);

    cv.toBlob(function (b) {
      if (!b) { note('这张长图生成失败了，换浏览器再试一次。'); return; }
      var a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = '声音地图册-' + sorted.length + '条.png';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      note('长图已导出（' + W + '×' + H + '）。');
    }, 'image/png');
  }

  function note(t) { var n = $('#export-note'); n.textContent = t; n.hidden = false; }

  // ============ 录音 ============
  var rec = null, chunks = [], recTimer = null, recStart = 0, lastBlob = null, stream = null;
  function startRec() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $('#perm-note').textContent = '这个浏览器不支持麦克风录音。可以用示例走完整个流程。';
      $('#perm-note').hidden = false; return;
    }
    navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false } })
      .then(function (s) {
        stream = s; chunks = [];
        rec = new MediaRecorder(s);
        rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        rec.onstop = function () {
          s.getTracks().forEach(function (t) { t.stop(); });
          lastBlob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
          finishRec(lastBlob);
        };
        rec.start();
        recStart = Date.now();
        $('#rec-dot').classList.add('on'); $('#rec-label').textContent = '停止';
        recTimer = setInterval(function () {
          var sec = (Date.now() - recStart) / 1000;
          $('#rec-time').textContent = '0:' + String(Math.floor(sec)).padStart(2, '0');
          if (sec >= 30) stopRec();
        }, 200);
      })
      .catch(function (e) {
        $('#perm-note').textContent = '麦克风没授权（' + (e.name || '未知原因') + '）。浏览器设置里放开权限再试，或先用示例走一遍。';
        $('#perm-note').hidden = false;
      });
  }
  function stopRec() {
    if (recTimer) { clearInterval(recTimer); recTimer = null; }
    $('#rec-dot').classList.remove('on'); $('#rec-label').textContent = '按住录音';
    if (rec && rec.state !== 'inactive') rec.stop();
  }
  function finishRec(blob) {
    var sec = (Date.now() - recStart) / 1000;
    if (sec < 1.2) { note(''); $('#rec-hint').textContent = '太短了（不到 1.2 秒），再来一次。'; return; }
    $('#rec-meta').hidden = false; $('#rec-actions').hidden = false;
    if (!$('#in-when').value) {
      var d = new Date();
      $('#in-when').value = (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日 ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }
    $('#rec-hint').textContent = '录了 ' + sec.toFixed(1) + ' 秒。给它起个名字，然后收进地图册。';
  }

  // ============ 事件 ============
  $('#btn-start').onclick = function () { show('record'); };
  $('#btn-demo').onclick = function () { show('demo'); };
  $('#btn-demo-back').onclick = function () { show('home'); };
  $('#btn-rec-back').onclick = function () { show('home'); };
  $('#btn-atlas-back').onclick = function () { show('home'); };
  $('#btn-another').onclick = function () { show('record'); };
  $('#btn-to-atlas').onclick = function () { renderAtlas(); show('atlas'); };
  $('#btn-atlas-record').onclick = function () { show('record'); };
  $('#btn-rec').onclick = function () { rec && rec.state === 'recording' ? stopRec() : startRec(); };
  $('#btn-export').onclick = exportLongImage;
  $('#btn-redo').onclick = function () {
    $('#rec-meta').hidden = true; $('#rec-actions').hidden = true; lastBlob = null;
    $('#rec-hint').textContent = '手机麦克风对着外面就行，不用刻意找安静。最长 30 秒。';
  };

  $('#preset-list').addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b) return;
    var p = PRESETS.filter(function (x) { return x.id === (b.dataset.play || b.dataset.analyze); })[0];
    if (!p) return;
    if (b.dataset.play) {
      b.textContent = '…';
      loadPreset(p).then(function (buf) { play(buf); b.textContent = '▶ 试听'; })
        .catch(function (e) { b.textContent = '载入失败'; });
    } else {
      b.textContent = '分析中…';
      runAnalyze0(p, true).then(function () { b.textContent = '分析这条'; });
    }
  });

  function runAnalyze0(p, keepIt) {
    return loadPreset(p).then(function (buf) {
      return runAnalyze(buf, { name: p.name, when: p.when, preset: true, file: p.file });
    }).then(function (r) {
      if (keepIt) return keep(r).then(function () { present(r); });
      present(r);
    });
  }

  $('#btn-add-all').onclick = function () {
    var btn = this; btn.disabled = true; btn.textContent = '分析中…';
    PRESETS.reduce(function (chain, p) {
      return chain.then(function () {
        return loadPreset(p).then(function (buf) {
          return runAnalyze(buf, { name: p.name, when: p.when, preset: true, file: p.file });
        }).then(keep);
      });
    }, Promise.resolve()).then(function () {
      btn.disabled = false; btn.textContent = '三段都收进地图册';
      renderAtlas(); show('atlas');
    }).catch(function () {
      btn.disabled = false; btn.textContent = '三段都收进地图册';
      note('示例载入失败，刷新页面再试。');
    });
  };

  $('#btn-keep').onclick = function () {
    if (!lastBlob) return;
    var btn = this; btn.disabled = true; btn.textContent = '分析中…';
    decode(lastBlob).then(function (buf) {
      return runAnalyze(buf, {
        name: $('#in-name').value.trim() || '未命名', when: $('#in-when').value.trim(),
        preset: false, wav: null
      }).then(function (r) { return wavBase64(buf).then(function (b64) { r.meta.wav = b64; return r; }); });
    }).then(function (r) {
      return keep(r).then(function () { present(r); });
    }).catch(function (e) {
      note('录音解析失败（' + (e.message || e.name || '格式不支持') + '）。可以重录一次。');
      show('record');
    }).then(function () { btn.disabled = false; btn.textContent = '收进地图册'; });
  };

  $('#atlas-list').addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.delId) {
      idbDel(b.dataset.delId).then(function () {
        entries = entries.filter(function (e) { return e.id !== b.dataset.delId; });
        renderAtlas();
      });
      return;
    }
    if (b.dataset.playId) {
      var e = entries.filter(function (x) { return x.id === b.dataset.playId; })[0];
      if (e) entryBuffer(e).then(play).catch(function () { b.textContent = '不可播'; });
    }
  });

  // ============ 启动 ============
  renderPresets();
  idbAll().then(function (list) {
    entries = list || [];
    if (entries.length) renderAtlas();
  }).catch(function () { entries = []; });

})();
