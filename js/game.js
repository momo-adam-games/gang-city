/* مدينة الجريمة — game loop, player, jobs, police, HUD */
(function (G) {
  'use strict';

  var W = null, ctx = null, cvs = null;
  var SCALE = 3, VIEW_W = 200, VIEW_H = 430;
  var cam = { x: 0, y: 0 };
  var last = 0, t = 0, paused = true, started = false;
  var SAVE_KEY = 'gangcity_v1';

  var S = {
    money: 50, health: 100, wanted: 0, hq: false,
    carsSold: 0, jobsDone: 0, deliveryStage: 0, deliveryTarget: null,
    deliveryTime: 0, washHold: 0, unloadHold: 0, lastCrime: -99, dayTime: 0.3
  };

  var player = { x: 0, y: 0, heading: 0, phase: 0, shirt: '#3d4e63', car: null, hurt: 0 };
  var traffic = [], peds = [], police = [], parked = [];
  var input = { x: 0, y: 0, run: false, action: false, actionEdge: false, horn: false, fire: false };
  var nearest = null;
  var toastTimer = 0;

  /* ------------------------------------------------------------------ */
  /* boot                                                                */
  /* ------------------------------------------------------------------ */

  function $(id) { return document.getElementById(id); }

  function resize() {
    var w = window.innerWidth, h = window.innerHeight;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    cvs.width = Math.round(w * dpr); cvs.height = Math.round(h * dpr);
    cvs.style.width = w + 'px'; cvs.style.height = h + 'px';
    SCALE = Math.max(2, Math.round(cvs.width / 200));
    VIEW_W = cvs.width / SCALE; VIEW_H = cvs.height / SCALE;
    ctx = cvs.getContext('2d');
    ctx.imageSmoothingEnabled = false;
  }

  function loadSave() {
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) { return null; }
  }

  function save() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        v: 2, money: S.money, hq: S.hq, carsSold: S.carsSold, jobsDone: S.jobsDone,
        x: Math.round(player.x), y: Math.round(player.y), dayTime: S.dayTime,
        zones: (G.gangsSaveData ? G.gangsSaveData().zones : []),
        crew: (G.gangsSaveData ? G.gangsSaveData().crew : 0)
      }));
    } catch (e) { }
  }

  function boot() {
    cvs = $('game');
    resize();
    window.addEventListener('resize', resize);
    W = G.genWorld(20261227);
    G.world = W;
    parked = W.parked.slice();
    traffic = G.spawnTraffic(W);
    peds = G.spawnPeds(W);
    police = G.spawnPolice(W);
    player.x = W.start.x; player.y = W.start.y;
    cam.x = player.x - VIEW_W / 2; cam.y = player.y - VIEW_H / 2;

    var saved = loadSave();
    if (saved) {
      S.money = saved.money; S.hq = !!saved.hq; S.carsSold = saved.carsSold || 0;
      S.jobsDone = saved.jobsDone || 0;
      if (saved.x && saved.y) { player.x = saved.x; player.y = saved.y; }
    }

    G.toast = flash;
    G.saveGame = save;
    G.initGangs(W, saved);
    bindInput();
    requestAnimationFrame(frame);
    updateHUD(true);
  }

  /* ------------------------------------------------------------------ */
  /* input                                                               */
  /* ------------------------------------------------------------------ */

  function bindInput() {
    var stick = $('stick'), knob = $('stick-knob');
    var stickId = null, cx = 0, cy = 0, R = 44;

    function stickStart(e) {
      var p = e.changedTouches ? e.changedTouches[0] : e;
      stickId = p.identifier !== undefined ? p.identifier : 'm';
      var r = stick.getBoundingClientRect();
      cx = r.left + r.width / 2; cy = r.top + r.height / 2;
      stickMove(e);
    }
    function stickMove(e) {
      if (stickId === null) return;
      var p = e;
      if (e.changedTouches) {
        var found = null;
        for (var i = 0; i < e.changedTouches.length; i++) {
          if (e.changedTouches[i].identifier === stickId) found = e.changedTouches[i];
        }
        if (!found) return;
        p = found;
      }
      var dx = p.clientX - cx, dy = p.clientY - cy;
      var d = Math.sqrt(dx * dx + dy * dy) || 1;
      var cl = Math.min(d, R);
      knob.style.transform = 'translate(' + (dx / d * cl) + 'px,' + (dy / d * cl) + 'px)';
      input.x = dx / R; input.y = dy / R;
      var mag = Math.min(1, d / R);
      var m = Math.sqrt(input.x * input.x + input.y * input.y) || 1;
      input.x = input.x / m * mag; input.y = input.y / m * mag;
      e.preventDefault && e.preventDefault();
    }
    function stickEnd() {
      stickId = null; input.x = 0; input.y = 0;
      knob.style.transform = 'translate(0,0)';
    }
    stick.addEventListener('touchstart', stickStart, { passive: false });
    stick.addEventListener('touchmove', stickMove, { passive: false });
    stick.addEventListener('touchend', stickEnd);
    stick.addEventListener('touchcancel', stickEnd);
    stick.addEventListener('mousedown', function (e) { stickStart(e); e.preventDefault(); });
    window.addEventListener('mousemove', function (e) { if (stickId === 'm') stickMove(e); });
    window.addEventListener('mouseup', function () { if (stickId === 'm') stickEnd(); });

    function holdBtn(id, onDown, onUp) {
      var el = $(id);
      el.addEventListener('touchstart', function (e) { e.preventDefault(); el.classList.add('press'); onDown(); }, { passive: false });
      el.addEventListener('touchend', function (e) { e.preventDefault(); el.classList.remove('press'); onUp && onUp(); }, { passive: false });
      el.addEventListener('touchcancel', function () { el.classList.remove('press'); onUp && onUp(); });
      el.addEventListener('mousedown', function (e) { e.preventDefault(); el.classList.add('press'); onDown(); });
      el.addEventListener('mouseup', function () { el.classList.remove('press'); onUp && onUp(); });
      el.addEventListener('mouseleave', function () { if (el.classList.contains('press')) { el.classList.remove('press'); onUp && onUp(); } });
    }

    holdBtn('b-action', function () { input.action = true; input.actionEdge = true; }, function () { input.action = false; });
    holdBtn('b-run', function () { input.run = true; }, function () { input.run = false; });
    holdBtn('b-fire', function () { input.fire = true; }, function () { input.fire = false; });
    $('b-crew').addEventListener('click', function (e) { e.preventDefault(); G.gangsRecruit(); updateHUD(true); });

    window.addEventListener('keydown', function (e) {
      var k = e.key.toLowerCase();
      if (k === 'w' || k === 'arrowup') input.y = -1;
      else if (k === 's' || k === 'arrowdown') input.y = 1;
      else if (k === 'a' || k === 'arrowleft') input.x = -1;
      else if (k === 'd' || k === 'arrowright') input.x = 1;
      else if (k === 'shift') input.run = true;
      else if (k === 'e' || k === ' ') { input.action = true; input.actionEdge = true; }
      else if (k === 'f') input.fire = true;
      else if (k === 'c') { G.gangsRecruit(); updateHUD(true); }
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].indexOf(k) >= 0) e.preventDefault();
    });
    window.addEventListener('keyup', function (e) {
      var k = e.key.toLowerCase();
      if (k === 'w' || k === 'arrowup') input.y = 0;
      if (k === 's' || k === 'arrowdown') input.y = 0;
      if (k === 'a' || k === 'arrowleft') input.x = 0;
      if (k === 'd' || k === 'arrowright') input.x = 0;
      if (k === 'shift') input.run = false;
      if (k === 'e' || k === ' ') input.action = false;
      if (k === 'f') input.fire = false;
    });

    G.inputState = input;
    $('b-start').addEventListener('click', startGame);
    document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
  }

  function horn() {
    if (!player.car) return;
    flash('كلاكس', '');
  }

  function startGame() {
    $('start').classList.add('hide');
    started = true; paused = false;
    flash('يلا بينا — معاك 50 جنيه', 'good');
    setTimeout(save, 400);
  }

  /* ------------------------------------------------------------------ */
  /* helpers                                                             */
  /* ------------------------------------------------------------------ */

  function flash(msg, cls) {
    var el = $('toast');
    el.textContent = msg;
    el.className = 'on ' + (cls || '');
    toastTimer = 2.6;
  }

  function d2(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; }

  function inView(x, y, pad) {
    pad = pad || 40;
    return x > cam.x - pad && x < cam.x + VIEW_W + pad && y > cam.y - pad && y < cam.y + VIEW_H + pad;
  }

  /* ------------------------------------------------------------------ */
  /* update                                                              */
  /* ------------------------------------------------------------------ */

  function update(dt) {
    t += dt;
    S.dayTime = (S.dayTime + dt / 600) % 1;

    if (player.car) driveUpdate(dt); else walkUpdate(dt);

    var threats = [];
    if (player.car && Math.abs(player.car.speed) > 45) threats.push({ x: player.car.x, y: player.car.y, r: 30 });
    for (var i = 0; i < traffic.length; i++) {
      if (traffic[i].speed > 32 && inView(traffic[i].x, traffic[i].y, 80)) threats.push({ x: traffic[i].x, y: traffic[i].y, r: 20 });
    }

    G.updateTraffic(traffic, dt, t);
    G.updatePeds(peds, dt, threats);
    G.updatePolice(police, dt, t, player, S.wanted);

    crimeCheck(dt);
    G.gangsUpdate(dt, t);
    jobsUpdate(dt);
    nearest = findNearest();

    /* camera */
    var tx = (player.car ? player.car.x : player.x) - VIEW_W / 2;
    var ty = (player.car ? player.car.y : player.y) - VIEW_H / 2;
    if (player.car) { tx += Math.cos(player.car.heading) * 12; ty += Math.sin(player.car.heading) * 12; }
    cam.x += (tx - cam.x) * Math.min(1, 7 * dt);
    cam.y += (ty - cam.y) * Math.min(1, 7 * dt);
    cam.x = Math.max(0, Math.min(G.MAP_PX - VIEW_W, cam.x));
    cam.y = Math.max(0, Math.min(G.MAP_PX - VIEW_H, cam.y));

    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) $('toast').className = '';
    }

    S.washHold = Math.max(0, S.washHold - dt * 0.6);
    S.unloadHold = Math.max(0, S.unloadHold - dt * 0.6);
    if (player.hurt > 0) player.hurt -= dt;
    if (player.flash > 0) player.flash -= dt;
  }

  function wrapA(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  /* tiny synth: gunshots and crashes without any audio files */
  var actx = null;
  G.sfx = function (kind) {
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      var t = actx.currentTime;
      var g = actx.createGain();
      g.connect(actx.destination);
      var o = actx.createOscillator(), o2 = actx.createOscillator();
      if (kind === 'shot') {
        o.type = 'square'; o.frequency.setValueAtTime(300, t);
        o.frequency.exponentialRampToValueAtTime(70, t + 0.09);
        o2.type = 'triangle'; o2.frequency.setValueAtTime(120, t);
        g.gain.setValueAtTime(0.10, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.10);
        o.connect(g); o2.connect(g);
        o.start(t); o2.start(t); o.stop(t + 0.11); o2.stop(t + 0.11);
      } else if (kind === 'crash') {
        o.type = 'sawtooth'; o.frequency.setValueAtTime(150, t);
        o.frequency.exponentialRampToValueAtTime(38, t + 0.22);
        o2.type = 'square'; o2.frequency.setValueAtTime(70, t);
        g.gain.setValueAtTime(0.16, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
        o.connect(g); o2.connect(g);
        o.start(t); o2.start(t); o.stop(t + 0.26); o2.stop(t + 0.26);
      } else {
        o.type = 'triangle'; o.frequency.setValueAtTime(520, t);
        o.frequency.exponentialRampToValueAtTime(180, t + 0.12);
        g.gain.setValueAtTime(0.09, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
        o.connect(g); o.start(t); o.stop(t + 0.15);
      }
    } catch (err) {}
  };

  function walkUpdate(dt) {
    var mag = Math.sqrt(input.x * input.x + input.y * input.y);
    var sp = input.run ? 88 : 48;
    if (mag > 0.08) {
      var nx = input.x / Math.max(1, mag), ny = input.y / Math.max(1, mag);
      var vx = nx * sp * Math.min(1, mag) * dt;
      var vy = ny * sp * Math.min(1, mag) * dt;
      if (!G.circleBlocked(W, player.x + vx, player.y, 5)) player.x += vx;
      if (!G.circleBlocked(W, player.x, player.y + vy, 5)) player.y += vy;
      player.heading = Math.atan2(ny, nx);
      player.phase += dt * (input.run ? 11 : 7);
    } else {
      player.phase += dt * 2;
    }
    /* push out of cars */
    pushFromCars(dt);
    if (S.health < 100) S.health = Math.min(100, S.health + dt * 0.9);
  }

  function pushFromCars(dt) {
    for (var i = 0; i < traffic.length; i++) {
      var c = traffic[i];
      if (!inView(c.x, c.y, 30)) continue;
      var dx = player.x - c.x, dy = player.y - c.y;
      var dd = dx * dx + dy * dy;
      if (dd < 220 && c.speed > 26) {
        var d = Math.sqrt(dd) || 1;
        player.x += (dx / d) * 26 * dt;
        player.y += (dy / d) * 26 * dt;
        if (S.health > 8 && Math.random() < 0.5) S.health -= 0.55;
      }
    }
  }

  function driveUpdate(dt) {
    var car = player.car;
    var mag = Math.min(1, Math.sqrt(input.x * input.x + input.y * input.y));
    var maxSp = 210, maxRev = -80;
    if (car.steer === undefined) car.steer = 0;
    if (car.slip === undefined) car.slip = 0;

    if (mag > 0.12) {
      /* the car turns toward the way you point the stick, smoothly */
      var want = Math.atan2(input.y, input.x);
      var diff = wrapA(want - car.heading);
      var rev = Math.abs(diff) > 2.2;                /* stick points against the car */

      if (!rev) {
        var wantSteer = Math.max(-1, Math.min(1, diff / 0.55));
        car.steer += (wantSteer - car.steer) * Math.min(1, 9 * dt);

        var sp01 = Math.min(1, Math.abs(car.speed) / maxSp);
        var maxTurn = 3.3 - 1.9 * sp01;              /* tight when slow, wide when fast */
        var grip = 0.4 + 0.6 * Math.min(1, Math.abs(car.speed) / 34);
        var turn = car.steer * maxTurn * grip;
        if (car.speed < -4) turn = -turn;
        car.heading = wrapA(car.heading + turn * dt);

        /* keep the power on through a turn; only a sharp angle slows you */
        var fwd = Math.cos(diff);
        if (fwd > -0.35) car.speed += Math.max(0.5, fwd) * 215 * dt;
        else car.speed += fwd * 340 * dt;
      } else {
        /* stick pulled against the car: clear braking, then reverse */
        car.steer *= (1 - Math.min(1, 9 * dt));
        if (car.speed > 10) car.speed -= 400 * dt;
        else if (car.speed > -70) car.speed -= 120 * dt;
      }
    } else {
      car.steer *= (1 - Math.min(1, 7 * dt));
      var drag = 55 + Math.abs(car.speed) * 0.6;      /* coast down, never a dead stop */
      car.speed -= Math.sign(car.speed) * Math.min(Math.abs(car.speed), drag * dt);
    }

    if (input.run) {                                  /* handbrake */
      car.speed -= Math.sign(car.speed) * Math.min(Math.abs(car.speed), 460 * dt);
      car.slip *= 1 + 3 * dt;
    }

    car.speed *= (1 - 0.32 * dt);
    car.speed = Math.max(maxRev, Math.min(maxSp, car.speed));
    car.braking = input.run;

    /* body weight: a little sideways slip through a fast turn */
    var slipWant = -car.steer * car.speed * 0.17 * Math.min(1, Math.abs(car.speed) / 90);
    car.slip += (slipWant - car.slip) * Math.min(1, 6 * dt);

    var hx = Math.cos(car.heading), hy = Math.sin(car.heading);
    var nx = car.x + (hx * car.speed - hy * car.slip) * dt;
    var ny = car.y + (hy * car.speed + hx * car.slip) * dt;
    var cw = car.w - 2, chh = car.h - 2;

    if (!G.rectBlocked(W, nx, ny, car.heading, cw, chh)) {
      car.x = nx; car.y = ny;
    } else {
      /* glance off corners instead of stopping dead on them */
      var done = false, k, sgn;
      for (k = 1; k <= 3 && !done; k++) {
        for (sgn = -1; sgn <= 1 && !done; sgn += 2) {
          var hh = wrapA(car.heading + sgn * 0.16 * k);
          var gx = car.x + Math.cos(hh) * car.speed * dt;
          var gy = car.y + Math.sin(hh) * car.speed * dt;
          if (!G.rectBlocked(W, gx, gy, car.heading, cw, chh)) { car.x = gx; car.y = gy; done = true; }
        }
      }
      if (!done) {
        if (!G.rectBlocked(W, nx, car.y, car.heading, cw, chh)) car.x = nx;
        else if (!G.rectBlocked(W, car.x, ny, car.heading, cw, chh)) car.y = ny;
        else {
          if (Math.abs(car.speed) > 55 && G.sfx) G.sfx('crash');
          car.speed *= 0.22;                          /* thud, not a rubber bounce */
          car.bump = 0.28;
        }
        car.slip *= 0.25;
      }
    }
    if (car.bump > 0) car.bump -= dt;
    if (car.x < 20 || car.x > G.MAP_PX - 20 || car.y < 20 || car.y > G.MAP_PX - 20) {
      if (Math.abs(car.speed) > 50 && G.sfx) G.sfx('crash');
      car.speed *= 0.15;
    }
    car.x = Math.max(20, Math.min(G.MAP_PX - 20, car.x));
    car.y = Math.max(20, Math.min(G.MAP_PX - 20, car.y));

    player.x = car.x; player.y = car.y; player.heading = car.heading;

    /* hitting pedestrians is a crime */
    for (var i = 0; i < peds.length; i++) {
      var p = peds[i];
      if (!inView(p.x, p.y, 20)) continue;
      if (d2(p.x, p.y, car.x, car.y) < 130 && Math.abs(car.speed) > 40) {
        p.flee = 1.6;
        var a = Math.atan2(p.y - car.y, p.x - car.x);
        p.vx = Math.cos(a) * 70; p.vy = Math.sin(a) * 70;
        if (Math.random() < 0.12) sawCrime(1, 'خبطت حد!');
      }
    }
    if (S.health < 100) S.health = Math.min(100, S.health + dt * 0.6);
  }

  /* ------------------------------------------------------------------ */
  /* crime + police                                                      */
  /* ------------------------------------------------------------------ */

  function policeNear(r) {
    var best = 1e9;
    for (var i = 0; i < police.length; i++) {
      var d = d2(police[i].x, police[i].y, player.x, player.y);
      if (d < best) best = d;
    }
    return Math.sqrt(best) < r;
  }

  function sawCrime(level, msg) {
    S.lastCrime = t;
    if (policeNear(340)) {
      S.wanted = Math.min(3, Math.max(S.wanted, level));
      flash(msg || 'الشرطة شافتك!', 'bad');
    } else if (msg) {
      flash(msg, '');
    }
  }

  function crimeCheck(dt) {
    if (S.wanted > 0) {
      var close = false;
      for (var i = 0; i < police.length; i++) {
        if (d2(police[i].x, police[i].y, player.x, player.y) < 500 * 500) { close = true; break; }
      }
      if (!close && t - S.lastCrime > 22) {
        S.wanted = 0;
        flash('الشرطة بطلت تدور عليك', 'good');
      }
      for (var j = 0; j < police.length; j++) {
        var pc = police[j];
        if (pc.mode === 'chase' && d2(pc.x, pc.y, player.x, player.y) < 26 * 26) {
          busted();
          break;
        }
      }
    }
    if (S.health <= 0) hospital();
  }

  function busted() {
    var fine = Math.min(S.money, Math.max(20, Math.round(S.money * 0.3)));
    S.money -= fine;
    S.wanted = 0; S.health = 100;
    if (player.car) { player.car.dead = true; player.car = null; }
    player.x = S.hq ? G.blockRect(1, 2).x + 100 : W.start.x;
    player.y = S.hq ? G.blockRect(1, 2).y + 40 : W.start.y;
    for (var i = 0; i < police.length; i++) { police[i].mode = 'patrol'; G.respawnTraffic(police[i], true); police[i].w = 27; police[i].h = 13; }
    flash('اتقبض عليك — غرامة ' + fine + ' جنيه', 'bad');
    save();
  }

  function hospital() {
    var fee = Math.min(S.money, 100);
    S.money -= fee; S.health = 100; S.wanted = 0;
    if (player.car) { player.car.dead = true; player.car = null; }
    player.x = W.start.x; player.y = W.start.y;
    flash('روحت المستشفى — دفعت ' + fee + ' جنيه', 'bad');
    save();
  }

  /* ------------------------------------------------------------------ */
  /* jobs, cars, HQ                                                      */
  /* ------------------------------------------------------------------ */

  function jobsUpdate(dt) {
    if (S.deliveryStage === 1) {
      S.deliveryTime -= dt;
      if (S.deliveryTime <= 0) {
        S.deliveryStage = 0; S.deliveryTarget = null;
        flash('الطلب اتأخر — خلص الوقت', 'bad');
      }
    }
    /* hold jobs */
    if (nearest && input.action) {
      if (nearest.type === 'wash') {
        S.washHold += dt / 3.2;
        if (S.washHold >= 1) { S.washHold = 0; S.money += 35; S.jobsDone++; flash('+35 جنيه — غسلت عربية', 'good'); save(); }
      } else if (nearest.type === 'unload') {
        S.unloadHold += dt / 4.0;
        if (S.unloadHold >= 1) { S.unloadHold = 0; S.money += 45; S.jobsDone++; flash('+45 جنيه — نزّلت بضاعة', 'good'); save(); }
      }
    } else {
      S.washHold = 0; S.unloadHold = 0;
    }
  }

  function findNearest() {
    var px = player.car ? player.car.x : player.x;
    var py = player.car ? player.car.y : player.y;
    var i, d;

    if (player.car) {
      var ch = W.spots.chop;
      if (d2(px, py, ch.x, ch.y) < 90 * 90) {
        return { type: 'sell', label: 'بيع العربية', short: 'بيع', spot: ch };
      }
      return { type: 'exit', label: 'انزل العربية', short: 'انزل' };
    }

    var best = null, bestScore = 1e9;
    function consider(score, obj) { if (score < bestScore) { bestScore = score; best = obj; } }

    /* parked cars */
    for (i = 0; i < parked.length; i++) {
      var c = parked[i];
      if (c.taken) continue;
      d = Math.sqrt(d2(px, py, c.x, c.y));
      if (d < 72) consider(d, { type: 'enter', label: 'اركب العربية', short: 'اركب', car: c });
    }

    /* fixed spots win ties: their score is discounted */
    if (!S.hq) {
      var hq = W.spots.hq;
      d = Math.sqrt(d2(px, py, hq.x, hq.y));
      if (d < 52) consider(d * 0.55, { type: 'buyhq', label: 'اشترى المقر بـ700', short: 'اشترى' });
    }
    var dl = W.spots.delivery;
    if (S.deliveryStage === 0) {
      d = Math.sqrt(d2(px, py, dl.x, dl.y));
      if (d < 52) consider(d * 0.55, { type: 'delivery', label: 'استلم طلب توصيل', short: 'استلم' });
    }
    if (S.deliveryStage === 1 && S.deliveryTarget) {
      d = Math.sqrt(d2(px, py, S.deliveryTarget.x, S.deliveryTarget.y));
      if (d < 60) consider(d * 0.55, { type: 'deliver', label: 'سلّم الطلب', short: 'سلّم' });
    }
    var wa = W.spots.wash;
    d = Math.sqrt(d2(px, py, wa.x, wa.y));
    if (d < 58) consider(d * 0.55, { type: 'wash', label: 'اغسل عربية — اضغط مطول', short: 'اغسل' });
    var un = W.spots.unload;
    d = Math.sqrt(d2(px, py, un.x, un.y));
    if (d < 58) consider(d * 0.55, { type: 'unload', label: 'نزّل بضاعة — اضغط مطول', short: 'نزّل' });

    return best;
  }

  function doAction() {
    window.__actions = (window.__actions || 0) + 1;
    if (!nearest) return;
    if (nearest.type === 'enter') {
      var c = nearest.car;
      c.taken = true;
      player.car = {
        x: c.x, y: c.y, heading: c.ang, speed: 0, w: c.w, h: c.h,
        color: c.color, kind: c.kind, value: c.value, stolen: true
      };
      sawCrime(1, 'سرقت عربية!');
      flash('عربية مسروقة — وديها التشليح', 'good');
    } else if (nearest.type === 'exit') {
      var car = player.car;
      var ox = car.x - Math.cos(car.heading) * 22;
      var oy = car.y - Math.sin(car.heading) * 22;
      if (G.circleBlocked(W, ox, oy, 5)) { ox = car.x + 22; oy = car.y; }
      player.car = null;
      player.x = ox; player.y = oy;
    } else if (nearest.type === 'sell') {
      var val = player.car.value;
      S.money += val; S.carsSold++;
      player.car = null;
      player.x = W.spots.chop.x + 30; player.y = W.spots.chop.y + 26;
      flash('+ ' + val + ' جنيه — بعت العربية في التشليح', 'good');
      save();
    } else if (nearest.type === 'buyhq') {
      if (S.hq) return;
      if (S.money >= 700) {
        S.money -= 700; S.hq = true;
        flash('مبروك! المقر بقى بتاعك', 'good');
        save();
      } else {
        flash('محتاج 700 جنيه — معاك ' + S.money, 'bad');
      }
    } else if (nearest.type === 'delivery') {
      var pick2 = W.drops[Math.floor(Math.random() * W.drops.length)];
      S.deliveryStage = 1; S.deliveryTarget = pick2; S.deliveryTime = 120;
      flash('خد الطلب ووصّله — 120 ثانية', 'good');
    } else if (nearest.type === 'deliver') {
      S.deliveryStage = 0; S.deliveryTarget = null;
      S.money += 65; S.jobsDone++;
      flash('+65 جنيه — وصّلت الطلب', 'good');
      save();
    }
  }

  /* ------------------------------------------------------------------ */
  /* drawing                                                             */
  /* ------------------------------------------------------------------ */

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0a0d11';
    ctx.fillRect(0, 0, cvs.width, cvs.height);

    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    ctx.translate(-Math.round(cam.x), -Math.round(cam.y));

    /* ground */
    ctx.drawImage(W.mapCanvas, cam.x, cam.y, VIEW_W, VIEW_H, cam.x, cam.y, VIEW_W, VIEW_H);

    /* night tint */
    ctx.fillStyle = 'rgba(12,16,30,0.20)';
    ctx.fillRect(cam.x, cam.y, VIEW_W, VIEW_H);

    /* gang territory overlay */
    G.gangsDrawZones(ctx, cam, VIEW_W, VIEW_H, t);

    /* markers under entities */
    drawMarkers();

    /* parked cars */
    for (var i = 0; i < parked.length; i++) {
      var pc = parked[i];
      if (pc.taken) continue;
      if (!inView(pc.x, pc.y, 30)) continue;
      G.drawCar(ctx, { x: pc.x, y: pc.y, heading: pc.ang, w: pc.w, h: pc.h, color: pc.color, kind: pc.kind }, t);
    }

    /* actors sorted by y */
    var drawables = [];
    for (var a = 0; a < traffic.length; a++) {
      var tc = traffic[a];
      if (inView(tc.x, tc.y, 30)) drawables.push({ y: tc.y, f: (function (c) { return function () { G.drawCar(ctx, c, t); }; })(tc) });
    }
    for (var b = 0; b < police.length; b++) {
      var pcc = police[b];
      if (inView(pcc.x, pcc.y, 40)) drawables.push({ y: pcc.y, f: (function (c) { return function () { G.drawCar(ctx, c, t); }; })(pcc) });
    }
    for (var c2 = 0; c2 < peds.length; c2++) {
      var pd = peds[c2];
      if (inView(pd.x, pd.y, 20)) drawables.push({ y: pd.y, f: (function (p) { return function () { G.drawPed(ctx, p, t); }; })(pd) });
    }
    if (player.car) {
      var mc = player.car;
      drawables.push({
        y: mc.y, f: function () {
          ctx.save();
          ctx.globalAlpha = 0.55 + Math.sin(t * 4) * 0.2;
          ctx.fillStyle = '#ffe08a';
          ctx.beginPath();
          ctx.moveTo(mc.x, mc.y - 15);
          ctx.lineTo(mc.x - 3, mc.y - 21);
          ctx.lineTo(mc.x + 3, mc.y - 21);
          ctx.closePath(); ctx.fill();
          ctx.restore();
          G.drawCar(ctx, mc, t);
        }
      });
    } else {
      drawables.push({
        y: player.y - 0.1, f: function () {
          ctx.save();
          ctx.globalAlpha = 0.35 + Math.sin(t * 3) * 0.08;
          ctx.strokeStyle = '#ffe08a';
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.ellipse(player.x, player.y + 4, 8, 4, 0, 0, 6.283); ctx.stroke();
          ctx.restore();
          G.drawPlayer(ctx, player, t);
        }
      });
    }
    G.gangsPushEntities(function (item) { drawables.push(item); }, t, ctx);
    drawables.sort(function (a1, b1) { return a1.y - b1.y; });
    for (var d = 0; d < drawables.length; d++) drawables[d].f();
    G.gangsDrawBullets(ctx);

    /* traffic light bulbs */
    for (var l = 0; l < W.lights.length; l++) {
      var lt = W.lights[l];
      if (!inView(lt.x, lt.y, 10)) continue;
      var st = G.lightFor('v', lt.i, lt.j, t);
      var col = st === 'g' ? '#3ee06a' : st === 'y' ? '#ffd34a' : '#ff4a3a';
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(lt.x - 1.5, lt.y - 4.5, 3, 9);
      ctx.fillStyle = col;
      ctx.fillRect(lt.x - 1, lt.y - 4, 2, 2);
    }

    /* light glows */
    ctx.globalCompositeOperation = 'lighter';
    for (var g = 0; g < W.glows.length; g++) {
      var gl = W.glows[g];
      if (!inView(gl.x, gl.y, 60)) continue;
      ctx.globalAlpha = 0.42;
      ctx.drawImage(W.glowSprite, gl.x - 44, gl.y - 44, 88, 88);
    }
    /* headlights */
    ctx.globalAlpha = 0.30;
    for (var h = 0; h < traffic.length; h++) {
      var hc = traffic[h];
      if (!inView(hc.x, hc.y, 40)) continue;
      var fx = hc.x + Math.cos(hc.heading) * 16, fy = hc.y + Math.sin(hc.heading) * 16;
      ctx.drawImage(W.glowSprite, fx - 17, fy - 17, 34, 34);
    }
    if (player.car) {
      var pf = player.car;
      var pfx = pf.x + Math.cos(pf.heading) * 18, pfy = pf.y + Math.sin(pf.heading) * 18;
      ctx.globalAlpha = 0.42;
      ctx.drawImage(W.glowSprite, pfx - 20, pfy - 20, 40, 40);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    /* vignette */
    var vg = ctx.createRadialGradient(cam.x + VIEW_W / 2, cam.y + VIEW_H / 2, VIEW_H * 0.25, cam.x + VIEW_W / 2, cam.y + VIEW_H / 2, VIEW_H * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = vg;
    ctx.fillRect(cam.x, cam.y, VIEW_W, VIEW_H);
  }

  function marker(x, y, color, label, pulse) {
    var ph = (Math.sin(t * 3 + x) + 1) / 2;
    ctx.save();
    ctx.globalAlpha = 0.25 + ph * 0.25;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(x, y, 13 + ph * 3, 0, 6.283); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 6.283); ctx.fill();
    ctx.restore();
    if (label) {
      ctx.font = 'bold 6px Cairo, Tahoma, sans-serif';
      ctx.textAlign = 'center';
      var w = ctx.measureText(label).width + 8;
      ctx.fillStyle = 'rgba(8,11,15,0.82)';
      G.roundRect(ctx, x - w / 2, y - 20, w, 10, 3); ctx.fill();
      ctx.fillStyle = color;
      ctx.fillText(label, x, y - 12.5);
      ctx.textAlign = 'left';
    }
  }

  function drawMarkers() {
    var sp = W.spots;
    marker(sp.chop.x, sp.chop.y, '#ff8a5a', 'تشليح');
    marker(sp.unload.x, sp.unload.y, '#7cc8ff', 'تنزيل');
    marker(sp.wash.x, sp.wash.y, '#7ce0e8', 'غسيل');
    if (!S.hq) marker(sp.hq.x, sp.hq.y, '#ffe08a', 'مقر 700');
    else marker(sp.hq.x, sp.hq.y, '#7ce08a', 'مقرك');
    if (S.deliveryStage === 0) marker(sp.delivery.x, sp.delivery.y, '#ffe08a', 'توصيل');
    if (S.deliveryStage === 1 && S.deliveryTarget) marker(S.deliveryTarget.x, S.deliveryTarget.y, '#7ce08a', 'سلّم هنا');
  }

  /* ------------------------------------------------------------------ */
  /* HUD                                                                 */
  /* ------------------------------------------------------------------ */

  var hudT = 0;
  function updateHUD(force) {
    hudT -= 1;
    if (!force && hudT > 0) return;
    hudT = 6;

    $('money').textContent = S.money;
    var hp = Math.max(0, Math.min(100, S.health));
    var fill = $('hpfill');
    fill.style.width = hp + '%';
    fill.className = hp < 35 ? 'low' : '';

    var stars = $('stars');
    if (stars.childElementCount !== 3) {
      stars.innerHTML = '<i></i><i></i><i></i>';
    }
    for (var i = 0; i < 3; i++) {
      stars.children[i].className = i < S.wanted ? 'on' : '';
    }

    /* empire + zone bar */
    var gh = G.gangsHud();
    var emp = $('empire');
    var empTxt = 'مناطقك ' + gh.owned + ' · +' + gh.income + '/30ث · أفرادك ' + gh.crew;
    if (emp.textContent !== empTxt) emp.textContent = empTxt;

    var zb = $('zonebar');
    if (gh.zone) {
      var isYours = gh.zone.owner === 'you';
      var col = isYours ? G.YOU.color : G.GANG_DEF[gh.zone.gang].color;
      var zTxt = gh.zone.name + ' · ' + (isYours ? 'عصابتك' : G.GANG_DEF[gh.zone.gang].name) + (isYours ? '' : ' · باقي ' + gh.left);
      zb.innerHTML = '<i style="background:' + col + '"></i><span>' + zTxt + '</span>';
      zb.classList.add('on');
    } else {
      zb.classList.remove('on');
    }

    var cb = $('b-crew');
    var canCrew = S.money >= G.crewCost && gh.crew < G.maxCrew;
    cb.classList.toggle('off', !canCrew);
    if (cb.querySelector('em').textContent !== String(G.crewCost)) cb.querySelector('em').textContent = G.crewCost;

    /* action button */
    var b = $('b-action');
    if (nearest) {
      b.querySelector('span').textContent = nearest.short || nearest.label;
      b.classList.add('on');
    } else {
      b.querySelector('span').textContent = player.car ? 'انزل' : 'اركب';
      b.classList.remove('on');
    }
    $('b-run').querySelector('span').textContent = player.car ? 'فرامل' : 'جري';
    $('b-fire').querySelector('span').textContent = player.car ? 'اضرب' : 'اضرب';
    $('b-fire').classList.toggle('on', !player.car && input.fire);

    /* progress */
    var pr = $('progress');
    var hold = nearest && (nearest.type === 'wash' ? S.washHold : nearest.type === 'unload' ? S.unloadHold : 0);
    if (hold > 0.02) {
      pr.classList.add('on');
      $('progress-fill').style.width = Math.min(100, hold * 100) + '%';
    } else {
      pr.classList.remove('on');
    }

    /* objective */
    var obj = '';
    if (S.deliveryStage === 1) obj = 'وصّل الطلب — باقي ' + Math.ceil(S.deliveryTime) + ' ثانية';
    else if (player.car) obj = 'خد العربية للتشليح وبيعها';
    else if (!S.hq) obj = 'اشتغل واجمع 700 جنيه واشترى مقر';
    else {
      var gh = G.gangsHud();
      if (!gh.crew) obj = 'جند أول فرد في عصابتك — 300 جنيه (زرار «جند فرد»)';
      else if (!gh.owned) obj = 'روح لمنطقة عصابة واقضى عليهم وخدها';
      else if (gh.owned < 3) obj = 'خد منطقة تانية — معاك ' + gh.owned + ' و' + gh.income + ' جنيه كل 30 ثانية';
      else obj = 'عصابتك مسيطرة على ' + gh.owned + ' مناطق — ' + gh.income + ' جنيه كل 30 ثانية';
    }
    var oel = $('objective');
    if (oel.textContent !== obj) oel.textContent = obj;
    oel.classList.add('on');
  }

  function drawMinimap() {
    var mm = $('minimap');
    var c = mm.getContext('2d');
    c.imageSmoothingEnabled = false;
    c.clearRect(0, 0, 132, 132);
    c.drawImage(W.minimap, 0, 0, 132, 132);
    var k = 132 / G.MAP_PX;
    G.gangsMinimap(c, k);
    /* markers */
    var pts = [
      [W.spots.chop.x, W.spots.chop.y, '#ff8a5a'],
      [W.spots.wash.x, W.spots.wash.y, '#7ce0e8'],
      [W.spots.unload.x, W.spots.unload.y, '#7cc8ff'],
      [W.spots.hq.x, W.spots.hq.y, S.hq ? '#7ce08a' : '#ffe08a'],
      [W.spots.delivery.x, W.spots.delivery.y, '#ffe08a']
    ];
    for (var i = 0; i < pts.length; i++) {
      c.fillStyle = pts[i][2];
      c.fillRect(pts[i][0] * k - 1.5, pts[i][1] * k - 1.5, 3, 3);
    }
    if (S.deliveryStage === 1 && S.deliveryTarget) {
      c.fillStyle = '#7ce08a';
      c.fillRect(S.deliveryTarget.x * k - 1.5, S.deliveryTarget.y * k - 1.5, 3, 3);
    }
    G.gangsDrawEnemyDots(c, k);
    /* police */
    c.fillStyle = '#5aa0ff';
    for (var p = 0; p < police.length; p++) c.fillRect(police[p].x * k - 1, police[p].y * k - 1, 2, 2);
    /* player */
    var px = (player.car ? player.car.x : player.x) * k;
    var py = (player.car ? player.car.y : player.y) * k;
    c.save();
    c.translate(px, py);
    c.rotate(player.heading);
    c.fillStyle = '#ffffff';
    c.beginPath(); c.moveTo(4, 0); c.lineTo(-2.6, -2.6); c.lineTo(-2.6, 2.6); c.closePath(); c.fill();
    c.restore();
  }

  /* ------------------------------------------------------------------ */
  /* loop                                                                */
  /* ------------------------------------------------------------------ */

  function tick(dt) {
    var pressed = input.actionEdge;
    input.actionEdge = false;
    update(dt);
    if (pressed) doAction();
    updateHUD(false);
    drawMinimap();
    if (Math.floor(t) % 12 === 0) save();
  }

  function frame(ts) {
    requestAnimationFrame(frame);
    if (!last) last = ts;
    var dt = Math.min(0.05, (ts - last) / 1000);
    last = ts;
    if (started && !paused && !window.__frozen) tick(dt);
    draw();
  }
  G.__tick = function (dt) { tick(dt); };

  /* demo scene for screenshots: player already driving a stolen car */
  function demoScene() {
    var cx = G.roadCenter(2), cy = G.roadCenter(2);
    player.car = {
      x: cx + 20, y: cy + 160, heading: -Math.PI / 2, speed: 120,
      w: 26, h: 13, color: '#b4362f', kind: 'sport', value: 620, stolen: true
    };
    player.x = player.car.x; player.y = player.car.y;
    S.money = 285; S.wanted = 1; S.lastCrime = 0;
    for (var i = 0; i < police.length; i++) {
      police[i].x = cx + 20 + (i - 1) * 26;
      police[i].y = cy + 210 + i * 30;
      police[i].mode = 'chase';
      police[i].heading = -Math.PI / 2;
    }
    cam.x = player.x - VIEW_W / 2; cam.y = player.y - VIEW_H / 2;
  }


  /* headless self-test: exercises the real interaction paths, returns a report */
  function selftest() {
    var out = {};
    out.startMoney = S.money;
    var car = null;
    for (var i = 0; i < parked.length; i++) if (!parked[i].taken) { car = parked[i]; break; }
    player.x = car.x + 12; player.y = car.y + 12;
    nearest = findNearest(); out.nearCar = nearest && nearest.type;
    doAction();
    out.inCar = !!player.car; out.stolen = !!(player.car && player.car.stolen);

    player.car.x = W.spots.chop.x; player.car.y = W.spots.chop.y;
    nearest = findNearest(); out.nearChop = nearest && nearest.type;
    var before = S.money; doAction();
    out.soldGain = S.money - before; out.inCarAfter = !!player.car;

    S.money = 800; player.car = null;
    player.x = W.spots.hq.x; player.y = W.spots.hq.y;
    nearest = findNearest(); out.nearHQ = nearest && nearest.type;
    doAction(); out.hq = S.hq; out.moneyAfterHQ = S.money;

    player.x = W.spots.delivery.x; player.y = W.spots.delivery.y;
    nearest = findNearest(); out.nearDelivery = nearest && nearest.type;
    doAction(); out.deliveryStage = S.deliveryStage;
    if (S.deliveryTarget) {
      player.x = S.deliveryTarget.x; player.y = S.deliveryTarget.y;
      nearest = findNearest(); out.nearDrop = nearest && nearest.type;
      var m0 = S.money; doAction();
      out.delivered = S.deliveryStage === 0; out.deliverGain = S.money - m0;
    }

    player.x = W.spots.wash.x; player.y = W.spots.wash.y;
    nearest = findNearest(); out.nearWash = nearest && nearest.type;
    S.washHold = 0.97; input.action = true;
    var m1 = S.money; jobsUpdate(0.2); out.washGain = S.money - m1;
    input.action = false;

    player.x = W.spots.unload.x; player.y = W.spots.unload.y;
    nearest = findNearest(); out.nearUnload = nearest && nearest.type;
    S.unloadHold = 0.97; input.action = true;
    var m2 = S.money; jobsUpdate(0.2); out.unloadGain = S.money - m2;
    input.action = false;

    S.wanted = 0;
    police[0].x = player.x + 40; police[0].y = player.y;
    sawCrime(1, 'test'); out.wantedAfterCrime = S.wanted;
    S.health = 100;
    player.car = { x: player.x, y: player.y, heading: 0, speed: 0, w: 26, h: 13, color: '#fff', kind: 'sedan', value: 300, stolen: true };
    out.driveBlockedTest = typeof G.rectBlocked(W, player.x, player.y, 0, 26, 13);
    return out;
  }
  G.selftest = selftest;


  function playtest() {
    var out = {};
    var stick = $('stick'), btn = $('b-action');
    var r = stick.getBoundingClientRect();
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var i;

    /* --- 1) walk speed, measured through the real stick handlers --- */
    player.x = G.roadCenter(2); player.y = G.roadCenter(2);
    var sx = player.x, sy = player.y;
    stick.dispatchEvent(new MouseEvent('mousedown', { clientX: cx + 42, clientY: cy, bubbles: true }));
    for (i = 0; i < 60; i++) tick(1 / 60);
    window.dispatchEvent(new MouseEvent('mouseup', {}));
    out.walkPxPerSec = Math.round(Math.hypot(player.x - sx, player.y - sy));

    /* --- 2) walk up to the closest parked car and press the action button --- */
    var car = null, bd = 1e9, c, dd;
    for (i = 0; i < parked.length; i++) {
      c = parked[i];
      if (c.taken) continue;
      dd = Math.hypot(c.x - player.x, c.y - player.y);
      if (dd < bd) { bd = dd; car = c; }
    }
    player.x = car.x + 40; player.y = car.y + 24;
    out.approachDist = Math.round(Math.hypot(player.x - car.x, player.y - car.y));
    tick(1 / 60);
    out.nearest = nearest && nearest.type;
    out.buttonLabel = btn.querySelector('span').textContent;
    out.actionsBefore = window.__actions || 0;

    btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    tick(1 / 60);
    btn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    out.actionsAfter = window.__actions || 0;
    out.inCar = !!player.car;
    out.stolen = !!(player.car && player.car.stolen);

    /* --- 3) drive with the stick --- */
    if (player.car) {
      var r2 = stick.getBoundingClientRect();
      stick.dispatchEvent(new MouseEvent('mousedown', { clientX: r2.left + r2.width / 2, clientY: r2.top + 6, bubbles: true }));
      var cx0 = player.car.x, cy0 = player.car.y;
      for (i = 0; i < 75; i++) tick(1 / 60);
      window.dispatchEvent(new MouseEvent('mouseup', {}));
      for (i = 0; i < 15; i++) tick(1 / 60);
      out.speed = player.car ? Math.round(player.car.speed) : -1;
      out.moved = player.car ? Math.round(Math.hypot(player.car.x - cx0, player.car.y - cy0)) : -1;
      out.carKept = !!player.car;
    }
    out.ok = !!out.inCar && !!out.stolen && out.speed > 20;
    document.title = 'PLAYTEST ' + JSON.stringify(out);
    return out;
  }
  G.playtest = playtest;


  function playtest2() {
    var out = {};
    var st = G.gangsState();
    out.zonesBefore = st.zones.map(function (z) { return z.name + ':' + z.owner; }).join(' | ');

    /* 1) recruit a crew member with the real recruit call */
    S.money = 1000;
    updateHUD(true);
    out.moneyBeforeRecruit = S.money;
    /* press the real on-screen button, not the function behind it */
    var cb = $('b-crew');
    out.crewBtnVisible = !!(cb && cb.offsetParent !== null);
    var ok = cb ? (cb.dispatchEvent(new MouseEvent('click', { bubbles: true })), G.gangsState().crew.length > 0) : G.gangsRecruit();
    out.recruited = !!ok;
    out.moneyAfterRecruit = S.money;
    out.crewAfterRecruit = G.gangsState().crew.length;

    /* 2) crew follows the player: walk for 4 seconds and see if he keeps up */
    var before = G.gangsState().crew[0];
    var px0 = player.x, py0 = player.y;
    out.crewDistStart = before ? Math.round(Math.hypot(before.x - player.x, before.y - player.y)) : -1;
    /* pick an open heading first, so the walk is not blocked by a wall */
    var bestA = 0, bestD = -1, a, f;
    for (a = 0; a < 8; a++) {
      player.x = px0; player.y = py0;
      input.x = Math.cos(a * Math.PI / 4); input.y = Math.sin(a * Math.PI / 4);
      for (f = 0; f < 45; f++) tick(1 / 60);
      var probe = Math.hypot(player.x - px0, player.y - py0);
      if (probe > bestD) { bestD = probe; bestA = a * Math.PI / 4; }
    }
    player.x = px0; player.y = py0;
    G.gangsCalm = true;                 /* test only: pause combat while measuring the follow */
    input.x = Math.cos(bestA); input.y = Math.sin(bestA);
    for (var i = 0; i < 240; i++) tick(1 / 60);
    input.x = 0; input.y = 0;
    var after = G.gangsState().crew[0];
    out.playerWalked = Math.round(Math.hypot(player.x - px0, player.y - py0));
    out.crewMoved = before && after ? Math.round(Math.hypot(after.x - before.x, after.y - before.y)) : -1;
    out.crewDistToPlayer = after ? Math.round(Math.hypot(after.x - player.x, after.y - player.y)) : -1;
    /* stand still for 2s: he should close the gap */
    for (var s2 = 0; s2 < 120; s2++) tick(1 / 60);
    var c2 = G.gangsState().crew[0];
    out.crewDistSettled = c2 ? Math.round(Math.hypot(c2.x - player.x, c2.y - player.y)) : -1;
    out.crewAlive = !!c2;
    G.gangsCalm = false;

    /* 3) fight inside a gang zone until it is ours */
    var zone = null, zl = G.gangsState().zones;
    for (var z = 0; z < zl.length; z++) if (zl[z].owner === 'gang' && zl[z].left > 0) { zone = zl[z]; break; }
    out.fightZone = zone.name;
    out.enemiesBefore = zone.left;
    var zx = null, zy = null;
    /* put the player in the middle of that zone */
    var defs = G.gangsZoneRect ? null : null;
    var cx = 0, cy = 0, cw = 0;
    var rect = G.gangsZoneRect(zone.id);
    player.x = (rect.x0 + rect.x1) / 2;
    player.y = (rect.y0 + rect.y1) / 2;
    /* hold the real fire button */
    var fb = $('b-fire');
    fb.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    out.fireBtnHeld = !!input.fire;
    var frames = 0;
    while (frames < 1800) {
      S.health = 100;                       /* test only: keep the tester alive */
      tick(1 / 60);
      frames++;
      var cur = G.gangsState().zones[zone.id];
      if (cur.owner === 'you') break;
    }
    fb.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    out.fireBtnReleased = !input.fire;
    var after2 = G.gangsState().zones[zone.id];
    out.framesToCapture = frames;
    out.zoneOwnerAfter = after2.owner;
    out.captured = after2.owner === 'you';
    out.enemiesLeft = after2.left;
    out.kills = S.kills || 0;

    /* 4) income */
    var m0 = S.money;
    for (var k = 0; k < 1900; k++) { S.health = 100; tick(1 / 60); }
    out.incomeGain = S.money - m0;
    out.ownedZones = G.gangsHud().owned;
    out.incomePer30 = G.gangsHud().income;

    document.title = 'PLAYTEST2 ' + JSON.stringify(out);
    return out;
  }

  /* driving feel: acceleration, speed dependent turning, braking, wall thud */
  function playtest3() {
    var out = {}, i;
    var car = parked[0];
    for (var q = 0; q < parked.length; q++) if (!parked[q].taken) { car = parked[q]; break; }
    car.taken = true; car.stolen = true; car.dead = false;
    car.x = G.roadCenter(2); car.y = G.roadCenter(2);
    car.heading = 0; car.speed = 0; car.steer = 0; car.slip = 0;
    player.car = car;

    /* 1) gas straight */
    input.x = 1; input.y = 0;
    for (i = 0; i < 120; i++) tick(1 / 60);
    out.speedAfter2s = Math.round(car.speed);

    /* 2) turn rate while fast (stick points 90 deg left of travel) */
    var h0 = car.heading;
    input.x = 0; input.y = -1;
    for (i = 0; i < 60; i++) tick(1 / 60);
    out.fastTurnDegPerSec = Math.round(Math.abs(wrapA(car.heading - h0)) * 57.3);
    out.speedWhileTurning = Math.round(car.speed);

    /* 3) turn rate while slow */
    car.speed = 40; car.heading = 0; car.steer = 0;
    h0 = car.heading;
    input.x = 0; input.y = -1;
    for (i = 0; i < 30; i++) tick(1 / 60);
    out.slowTurnDegPerSec = Math.round(Math.abs(wrapA(car.heading - h0)) * 57.3 * 2);

    /* 4) braking from speed with the stick pushed backwards */
    car.heading = 0; car.speed = 190; car.steer = 0;
    input.x = -1; input.y = 0;
    var framesToStop = 0, sx = car.x;
    while (Math.abs(car.speed) > 4 && framesToStop < 300) { tick(1 / 60); framesToStop++; }
    out.brakeFrames = framesToStop;
    out.brakeDistancePx = Math.round(Math.abs(car.x - sx));
    out.speedAfterBrake = Math.round(car.speed);

    /* 5) handbrake */
    car.heading = 0; car.speed = 190; car.steer = 0;
    input.x = 1; input.y = 0; input.run = true;
    for (i = 0; i < 40; i++) tick(1 / 60);
    out.handbrakeSpeed = Math.round(car.speed);
    input.run = false;

    /* 6) wall: drive at the map edge, must lose speed but never bounce backwards */
    car.x = G.MAP_PX - 60; car.y = G.roadCenter(2); car.heading = 0; car.speed = 200; car.steer = 0;
    input.x = 1; input.y = 0;
    for (i = 0; i < 90; i++) tick(1 / 60);
    out.wallSpeed = Math.round(car.speed);
    out.wallBouncedBack = car.speed < -5;

    /* 7) coasting: let go of the stick, the car rolls to a stop, not a dead stop */
    input.x = 0; input.y = 0;
    car.x = G.roadCenter(2); car.y = G.roadCenter(2);
    car.speed = 120; car.heading = 0;
    var f2 = 0;
    while (Math.abs(car.speed) > 3 && f2 < 600) { tick(1 / 60); f2++; }
    out.coastFrames = f2;

    input.x = 0; input.y = 0; input.run = false;
    player.car = null; car.taken = false; car.stolen = false;

    document.title = 'PLAYTEST3 ' + JSON.stringify(out);
    return out;
  }

  /* shooting: aim error, and no fire without a clear line */
  function playtest4() {
    var out = {}, i;
    var en = G.gangsEnemiesRef2();
    var e0 = null;
    for (i = 0; i < en.length; i++) if (!en[i].dead) { e0 = en[i]; break; }
    out.shooter = 'gang ' + e0.gang;

    /* stand 120px in front of him, in the open */
    var rect = G.gangsZoneRect(e0.zone);
    var cx = (rect.x0 + rect.x1) / 2, cy = (rect.y0 + rect.y1) / 2;
    var a = 0, placed = false;
    for (var t = 0; t < 24 && !placed; t++) {
      var ang = t * 0.26;
      var px = cx + Math.cos(ang) * 60, py = cy + Math.sin(ang) * 60;
      if (!G.circleBlocked(G.world, px, py, 6)) { player.x = px; player.y = py; placed = true; }
    }
    e0.x = player.x + 120; e0.y = player.y;
    e0.cool = 0.1; e0.aim = 0.2;
    player.car = null;

    var seen = {}, errs = [], shots = 0;
    for (i = 0; i < 180; i++) {
      S.health = 100;
      tick(1 / 60);
      var bs = G.gangsBullets();
      for (var k = 0; k < bs.length; k++) {
        var b = bs[k];
        if (b.team !== 'gang' || seen[b.id] || b.owner !== e0) continue;
        seen[b.id] = 1;
        shots++;
        var dir = Math.atan2(b.vy, b.vx);
        var ideal = Math.atan2(player.y - b.y, player.x - b.x);
        var d = Math.abs(wrapA(dir - ideal)) * 57.3;
        if (d < 90) errs.push(d);
      }
    }
    out.shotsIn3s = shots;
    out.aimErrorDeg = errs.length ? Math.round(errs.reduce(function (x, y) { return x + y; }, 0) / errs.length) : -1;
    out.maxAimErrorDeg = errs.length ? Math.round(Math.max.apply(null, errs)) : -1;

    /* now hide behind a building: he must hold fire */
    var hide = null;
    for (var gx = -260; gx <= 260 && !hide; gx += 20) {
      for (var gy = -260; gy <= 260 && !hide; gy += 20) {
        var hx = e0.x + gx, hy = e0.y + gy;
        if (Math.hypot(gx, gy) > 240 || Math.hypot(gx, gy) < 70) continue;
        if (G.circleBlocked(G.world, hx, hy, 6)) continue;
        if (!G.gangsHasLine(e0.x, e0.y, hx, hy)) hide = { x: hx, y: hy };
      }
    }
    out.hidBehindBuilding = !!hide;
    if (hide) {
      player.x = hide.x; player.y = hide.y;
      e0.cool = 0.1;
      var seen2 = {}, fired = 0;
      for (i = 0; i < 240; i++) {
        S.health = 100;
        tick(1 / 60);
        var bs2 = G.gangsBullets();
        for (var q2 = 0; q2 < bs2.length; q2++) {
          var b2 = bs2[q2];
          if (b2.team === 'gang' && b2.owner === e0 && !seen2[b2.id]) { seen2[b2.id] = 1; fired++; }
        }
      }
      out.shotsWhileHidden = fired;
      out.stillNoLine = !G.gangsHasLine(e0.x, e0.y, player.x, player.y);
    }
    document.title = 'PLAYTEST4 ' + JSON.stringify(out);
    return out;
  }
  G.playtest4 = playtest4;
  G.playtest3 = playtest3;
  G.playtest2 = playtest2;


  function sceneFight() {
    var rect = G.gangsZoneRect(0);
    player.x = (rect.x0 + rect.x1) / 2;
    player.y = (rect.y0 + rect.y1) / 2;
    G.gangsRecruit(); G.gangsRecruit();
    S.money = 940;
    var en = G.gangsEnemiesRef();

    /* let the camera settle on the player first */
    for (var w0 = 0; w0 < 55; w0++) tick(1 / 60);

    /* then bring the fight close so it reads on screen */
    var placed = 0;
    for (var i = 0; i < en.length && placed < 4; i++) {
      if (en[i].dead || en[i].zone !== 0) continue;
      var a = (placed / 4) * 6.283 + 0.4;
      en[i].x = player.x + Math.cos(a) * (52 + placed * 8);
      en[i].y = player.y + Math.sin(a) * (44 + placed * 6);
      en[i].alert = 4; en[i].ax = player.x; en[i].ay = player.y;
      en[i].cool = 0.02; en[i].aim = 0.9;
      if (placed === 0) en[i].hp = 6;
      placed++;
    }
    input.fire = true;
    for (var q = 0; q < 3; q++) tick(1 / 60);
    /* second volley so every muzzle flash is lit in the captured frame */
    for (var z3 = 0; z3 < en.length; z3++) if (!en[z3].dead && en[z3].zone === 0) en[z3].cool = 0;
    S.fireCool = 0;
    for (var q2 = 0; q2 < 2; q2++) tick(1 / 60);
    S.health = 74;
    window.__frozen = true;          /* hold this exact frame for the screenshot */
  }

  function sceneOwned() {
    var rect = G.gangsZoneRect(0);
    G.gangsCapture(0);
    player.x = rect.x0 + 150;
    player.y = rect.y0 + 300;
    S.money = 1240;
    G.gangsRecruit(); G.gangsRecruit();
    S.hq = true;
    S.money = 640;
    for (var i = 0; i < 60; i++) tick(1 / 60);
    window.__frozen = true;
  }

  window.onerror = function (m, src, ln) { window.__err = m + ' @' + (src || '') + ':' + ln; };

  window.addEventListener('DOMContentLoaded', function () {
    boot();
    var q = location.search;
    if (q.indexOf('auto=1') >= 0 || q.indexOf('scene=drive') >= 0) {
      $('start').classList.add('hide');
      $('start').style.display = 'none';
      started = true; paused = false;
    }
    if (q.indexOf('scene=drive') >= 0) demoScene();
    if (q.indexOf('playtest=1') >= 0) {
      setTimeout(function () {
        try { playtest(); } catch (e) { document.title = 'PLAYTEST-ERR ' + e.message; }
      }, 300);
    }
    if (q.indexOf('scene=fight') >= 0) {
      started = true; paused = false;
      $('start').classList.add('hide'); $('start').style.display = 'none';
      setTimeout(function () { try { sceneFight(); } catch (e) { document.title = 'SCENE-ERR ' + e.message; } }, 250);
    }
    if (q.indexOf('scene=owned') >= 0) {
      started = true; paused = false;
      $('start').classList.add('hide'); $('start').style.display = 'none';
      setTimeout(function () { try { sceneOwned(); } catch (e) { document.title = 'SCENE-ERR ' + e.message; } }, 250);
    }
    if (q.indexOf('playtest=2') >= 0) {
      setTimeout(function () {
        try { playtest2(); } catch (e) { document.title = 'PLAYTEST2-ERR ' + e.message + ' | ' + (e.stack || '').slice(0, 160); }
      }, 300);
    }
    if (q.indexOf('playtest=4') >= 0) {
      setTimeout(function () {
        try { playtest4(); } catch (e) { document.title = 'PLAYTEST4-ERR ' + e.message + ' | ' + (e.stack || '').slice(0, 140); }
      }, 300);
    }
    if (q.indexOf('playtest=3') >= 0) {
      setTimeout(function () {
        try { playtest3(); } catch (e) { document.title = 'PLAYTEST3-ERR ' + e.message + ' | ' + (e.stack || '').slice(0, 140); }
      }, 300);
    }
    if (q.indexOf('selftest=1') >= 0) {
      try { document.title = 'TEST ' + JSON.stringify(selftest()); }
      catch (e) { document.title = 'TEST-ERR ' + (e && e.message); }
    }
    if (q.indexOf('debug=1') >= 0) {
      setTimeout(function () {
        document.title = JSON.stringify({
          money: S.money, car: !!player.car, wanted: S.wanted,
          px: Math.round(player.x), py: Math.round(player.y),
          err: window.__err || '', cars: traffic.length, peds: peds.length
        });
      }, 2500);
    }
  });

  G.S = S;
  G.player = player;
})(window.G = window.G || {});
