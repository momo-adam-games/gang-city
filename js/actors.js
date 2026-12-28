/* مدينة الجريمة — traffic, pedestrians, police, sprite drawing */
(function (G) {
  'use strict';

  var LANE = G.LANE, ROAD_HALF = G.ROAD_HALF, MAP_PX = G.MAP_PX, NBLK = G.NBLK;

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  var BODY = ['#a8332c', '#2f5ab4', '#cfcfc6', '#2f8f8a', '#6b3fa0', '#b8762a', '#8a8f96', '#2b7a3f', '#39404a', '#c2444a', '#d9b13b', '#4a6b8a'];
  var PED_SHIRT = ['#b8543f', '#3f6bb8', '#c9c3b0', '#3f8f6b', '#8a5fb0', '#c08a3a', '#7f8a96', '#2f6b4a', '#a03a52', '#4a5a8a'];
  var PED_SKIN = ['#c98d63', '#a9714a', '#e0b088', '#8a5a38'];

  /* ---------------- traffic lights ---------------- */
  G.lightFor = function (axis, i, j, t) {
    var off = ((i * 3 + j * 5) % 9) * 0.9;
    var p = (t + off) % 17;
    var vGreen = p < 7, vYellow = p >= 7 && p < 8.5;
    var hGreen = p >= 8.5 && p < 15.5, hYellow = p >= 15.5 && p < 17;
    if (axis === 'v') return vGreen ? 'g' : vYellow ? 'y' : 'r';
    return hGreen ? 'g' : hYellow ? 'y' : 'r';
  };

  /* ---------------- traffic cars ---------------- */
  function targetLat(car) { return car.axis === 'v' ? -car.dir * LANE : car.dir * LANE; }

  G.spawnTraffic = function (W) {
    var list = [];
    var count = 82;
    for (var n = 0; n < count; n++) {
      var car = {};
      respawnTraffic(car, true);
      car.w = pick([26, 26, 33, 26, 30]);
      car.h = car.w === 33 ? 15 : car.w === 30 ? 14 : 13;
      car.kind = car.w === 33 ? 'van' : car.w === 30 ? 'pickup' : (Math.random() < 0.25 ? 'taxi' : 'sedan');
      car.color = car.kind === 'taxi' ? '#d9b13b' : pick(BODY);
      car.speed = car.maxSpeed * 0.8;
      car.heading = headingFor(car);
      list.push(car);
    }
    return list;
  };

  function headingFor(car) {
    if (car.axis === 'v') return car.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    return car.dir > 0 ? 0 : Math.PI;
  }

  function respawnTraffic(car, anywhere) {
    var axis = Math.random() < 0.5 ? 'v' : 'h';
    var ri = Math.floor(Math.random() * (NBLK + 1));
    var dir = Math.random() < 0.5 ? 1 : -1;
    var along = anywhere ? rnd(60, MAP_PX - 60) : (dir > 0 ? rnd(-40, 120) : rnd(MAP_PX - 120, MAP_PX + 40));
    if (dir > 0 && along > MAP_PX - 140) along = MAP_PX - 160;
    if (dir < 0 && along < 140) along = 160;
    car.axis = axis; car.ri = ri; car.dir = dir; car.along = along;
    car.lat = axis === 'v' ? -dir * LANE : dir * LANE;
    car.maxSpeed = rnd(52, 78);
    car.speed = car.maxSpeed;
    car.decided = false; car.turn = 's'; car.turnAt = -1;
    car.heading = headingFor(car);
    car.x = axis === 'v' ? G.roadCenter(ri) + car.lat : along;
    car.y = axis === 'v' ? along : G.roadCenter(ri) + car.lat;
    return car;
  }
  G.respawnTraffic = respawnTraffic;

  function applyTurn(car, crossIdx) {
    if (car.turn === 's') { car.decided = false; car.turnAt = -1; return; }
    var hv = car.axis === 'v' ? [0, car.dir] : [car.dir, 0];
    var nv = car.turn === 'r' ? [-hv[1], hv[0]] : [hv[1], -hv[0]];
    var nAxis = nv[0] !== 0 ? 'h' : 'v';
    var nDir = nv[0] !== 0 ? (nv[0] > 0 ? 1 : -1) : (nv[1] > 0 ? 1 : -1);
    var wx = car.x, wy = car.y;
    car.axis = nAxis; car.dir = nDir; car.ri = crossIdx;
    car.along = nAxis === 'v' ? wy : wx;
    car.lat = nAxis === 'v' ? wy - G.roadCenter(crossIdx) : wx - G.roadCenter(crossIdx);
    car.speed *= 0.55;
    car.decided = false; car.turn = 's'; car.turnAt = -1;
  }

  G.updateTraffic = function (list, dt, t) {
    var i, j, car;
    for (i = 0; i < list.length; i++) {
      car = list[i];
      var nextJ = null, dist = 1e9;
      for (j = 0; j <= NBLK; j++) {
        var c = G.roadCenter(j);
        var d = (c - car.along) * car.dir;
        if (d > 2 && d < dist) { dist = d; nextJ = j; }
      }
      if (nextJ === null) { respawnTraffic(car, false); continue; }

      if (!car.decided && dist < 62) {
        var boundary = (nextJ === 0 || nextJ === NBLK);
        if (boundary) car.turn = Math.random() < 0.5 ? 'l' : 'r';
        else {
          var r = Math.random();
          car.turn = r < 0.56 ? 's' : (r < 0.78 ? 'l' : 'r');
        }
        car.decided = true; car.turnAt = nextJ;
      }

      var target = car.maxSpeed;
      var light = G.lightFor(car.axis, car.ri, nextJ, t);
      if (light !== 'g' && dist < 36) target = 0;

      /* keep distance from car ahead */
      var gap = 1e9;
      for (j = 0; j < list.length; j++) {
        var o = list[j];
        if (o === car || o.axis !== car.axis || o.ri !== car.ri || o.dir !== car.dir) continue;
        var dd = (o.along - car.along) * car.dir;
        if (dd > 0 && dd < 50 && Math.abs(o.lat - car.lat) < 15) gap = Math.min(gap, dd);
      }
      if (gap < 48) target = Math.min(target, Math.max(0, (gap - 24) * 3.2));

      car.speed += clamp(target - car.speed, -300 * dt, 150 * dt);
      if (car.speed < 0) car.speed = 0;

      var prevAlong = car.along;
      car.along += car.dir * car.speed * dt;
      car.lat += clamp(targetLat(car) - car.lat, -120 * dt, 120 * dt);

      if (car.decided && car.turnAt === nextJ) {
        var cc = G.roadCenter(nextJ);
        var crossed = car.dir > 0 ? (prevAlong < cc && car.along >= cc) : (prevAlong > cc && car.along <= cc);
        if (crossed) {
          car.x = car.axis === 'v' ? G.roadCenter(car.ri) + car.lat : car.along;
          car.y = car.axis === 'v' ? car.along : G.roadCenter(car.ri) + car.lat;
          applyTurn(car, nextJ);
        }
      }

      car.x = car.axis === 'v' ? G.roadCenter(car.ri) + car.lat : car.along;
      car.y = car.axis === 'v' ? car.along : G.roadCenter(car.ri) + car.lat;

      var th = headingFor(car);
      var diff = ((th - car.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      car.heading += diff * Math.min(1, 9 * dt);

      if (car.along < -60 || car.along > MAP_PX + 60) respawnTraffic(car, false);
    }
  };

  /* ---------------- pedestrians ---------------- */
  function ringPos(blk, t) {
    var r = blk.rect, inset = 16;
    var x0 = r.x + inset, y0 = r.y + inset, w = r.w - 2 * inset, h = r.h - 2 * inset;
    var P = 2 * (w + h);
    t = ((t % P) + P) % P;
    if (t < w) return { x: x0 + t, y: y0, a: 0 };
    t -= w;
    if (t < h) return { x: x0 + w, y: y0 + t, a: 1 };
    t -= h;
    if (t < w) return { x: x0 + w - t, y: y0 + h, a: 2 };
    t -= w;
    return { x: x0, y: y0 + h - t, a: 3 };
  }

  function nearestT(blk, x, y) {
    var r = blk.rect, inset = 16;
    var x0 = r.x + inset, y0 = r.y + inset, w = r.w - 2 * inset, h = r.h - 2 * inset;
    var P = 2 * (w + h), best = 0, bd = 1e9;
    for (var t = 0; t < P; t += 8) {
      var p = ringPos(blk, t);
      var d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }

  G.spawnPeds = function (W) {
    var list = [];
    W.blocks.forEach(function (blk) {
      var n = 6 + Math.floor(Math.random() * 4);
      if (blk.type === 'park') n += 2;
      for (var i = 0; i < n; i++) {
        var p = {
          blk: blk,
          t: Math.random() * 800,
          dir: Math.random() < 0.5 ? 1 : -1,
          speed: rnd(15, 27),
          shirt: pick(PED_SHIRT),
          skin: pick(PED_SKIN),
          pants: pick(['#2b3442', '#3a3229', '#242a33', '#43372f']),
          phase: Math.random() * 6.28,
          flee: 0, vx: 0, vy: 0, x: 0, y: 0, heading: 0
        };
        var pos = ringPos(blk, p.t);
        p.x = pos.x; p.y = pos.y;
        list.push(p);
      }
    });
    return list;
  };

  G.updatePeds = function (list, dt, threats) {
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (p.flee > 0) {
        p.flee -= dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.vx *= 0.94; p.vy *= 0.94;
        p.heading = Math.atan2(p.vy, p.vx);
        if (p.flee <= 0) {
          p.t = nearestT(p.blk, p.x, p.y);
        }
        continue;
      }
      /* scare check */
      if (threats) {
        for (var k = 0; k < threats.length; k++) {
          var th = threats[k];
          var dx = p.x - th.x, dy = p.y - th.y;
          var d2 = dx * dx + dy * dy;
          if (d2 < th.r * th.r) {
            var d = Math.sqrt(d2) || 1;
            p.flee = rnd(1.1, 2.0);
            p.vx = (dx / d) * rnd(45, 80);
            p.vy = (dy / d) * rnd(45, 80);
            break;
          }
        }
        if (p.flee > 0) continue;
      }
      p.t += p.dir * p.speed * dt;
      var pos = ringPos(p.blk, p.t);
      p.heading = Math.atan2(pos.y - p.y, pos.x - p.x);
      p.x = pos.x; p.y = pos.y;
      p.phase += dt * (p.speed / 9);
      if (Math.random() < 0.004) p.dir *= -1;
    }
  };

  /* ---------------- police ---------------- */
  G.spawnPolice = function (W) {
    var list = [];
    for (var i = 0; i < 3; i++) {
      var car = {};
      respawnTraffic(car, true);
      car.w = 27; car.h = 13; car.kind = 'police';
      car.color = '#e8eaec';
      car.maxSpeed = 80;
      car.mode = 'patrol';
      car.siren = Math.random() * 6;
      car.heading = headingFor(car);
      list.push(car);
    }
    return list;
  };

  G.updatePolice = function (list, dt, t, player, wanted) {
    for (var i = 0; i < list.length; i++) {
      var car = list[i];
      car.siren += dt * 9;
      var dx = player.x - car.x, dy = player.y - car.y;
      var dist = Math.sqrt(dx * dx + dy * dy);

      if (wanted > 0 && dist < 1000) {
        car.mode = 'chase';
        var want = Math.atan2(dy, dx);
        var diff = ((want - car.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        car.heading += clamp(diff, -2.4 * dt, 2.4 * dt);
        var sp = 128 + wanted * 16;
        var nx = car.x + Math.cos(car.heading) * sp * dt;
        var ny = car.y + Math.sin(car.heading) * sp * dt;
        if (!G.rectBlocked(G.world, nx, ny, car.heading, car.w, car.h)) {
          car.x = nx; car.y = ny;
        } else {
          /* slide along obstacle */
          if (!G.rectBlocked(G.world, nx, car.y, car.heading, car.w, car.h)) car.x = nx;
          else if (!G.rectBlocked(G.world, car.x, ny, car.heading, car.w, car.h)) car.y = ny;
        }
        car.speed = sp;
      } else {
        if (car.mode === 'chase') { car.mode = 'patrol'; respawnTraffic(car, true); car.w = 27; car.h = 13; car.maxSpeed = 80; car.color = '#e8eaec'; }
        /* patrol: reuse traffic logic for a single car */
        G.updateTraffic([car], dt, t);
        car.color = '#e8eaec';
        car.w = 27; car.h = 13;
      }
    }
  };

  /* ---------------- drawing ---------------- */
  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r);
    c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r);
    c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }
  G.roundRect = roundRect;

  G.drawCar = function (c, car, t) {
    var w = car.w, h = car.h;
    c.save();
    c.translate(car.x, car.y);
    c.rotate(car.heading);
    var hw = w / 2, hh = h / 2;

    /* shadow */
    c.fillStyle = 'rgba(0,0,0,0.38)';
    roundRect(c, -hw + 2, -hh + 3, w, h, 3); c.fill();

    /* wheels */
    c.fillStyle = '#14161a';
    c.fillRect(-hw + 4, -hh - 1.5, 7, 3);
    c.fillRect(hw - 11, -hh - 1.5, 7, 3);
    c.fillRect(-hw + 4, hh - 1.5, 7, 3);
    c.fillRect(hw - 11, hh - 1.5, 7, 3);

    /* body */
    c.fillStyle = car.color;
    roundRect(c, -hw, -hh, w, h, 3.5); c.fill();
    /* body shade */
    c.fillStyle = 'rgba(0,0,0,0.22)';
    roundRect(c, -hw, hh - h * 0.32, w, h * 0.32, 3); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.10)';
    roundRect(c, -hw + 1, -hh + 1, w - 2, h * 0.26, 2); c.fill();

    /* cabin */
    c.fillStyle = 'rgba(18,22,28,0.88)';
    roundRect(c, -hw + 6, -hh + 2, w - 12, h - 4, 2); c.fill();
    /* roof */
    c.fillStyle = car.color;
    roundRect(c, -hw + 8, -hh + 3.5, w - 17, h - 7, 1.5); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.07)';
    roundRect(c, -hw + 9, -hh + 4.5, w - 19, 2.5, 1); c.fill();
    /* roof stripe / taxi sign */
    if (car.kind === 'taxi') {
      c.fillStyle = '#f2e6b8';
      c.fillRect(-3, -2.2, 6, 4.4);
      c.fillStyle = 'rgba(0,0,0,0.4)';
      c.fillRect(-3, -0.4, 6, 0.8);
    } else if (car.kind !== 'police' && car.kind !== 'van') {
      c.fillStyle = 'rgba(255,255,255,0.12)';
      c.fillRect(-hw + 9, -0.9, w - 19, 1.8);
    }
    /* windshield */
    c.fillStyle = 'rgba(120,150,175,0.42)';
    c.fillRect(hw - 9, -hh + 3, 3.5, h - 6);
    c.fillRect(-hw + 6, -hh + 3, 3, h - 6);

    /* police livery */
    if (car.kind === 'police') {
      c.fillStyle = '#1b2028';
      c.fillRect(-hw + 2, -hh + 1.5, w - 4, 3);
      c.fillRect(-hw + 2, hh - 4.5, w - 4, 3);
      var on = Math.sin(t * 9) > 0;
      c.fillStyle = on ? '#4a86ff' : '#2a3a5a';
      c.fillRect(-3, -hh + 4, 5, 4);
      c.fillStyle = on ? '#3a2a2a' : '#ff4a3a';
      c.fillRect(-3, hh - 8, 5, 4);
      /* siren sparkle */
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = on ? 'rgba(80,150,255,0.55)' : 'rgba(255,80,60,0.5)';
      c.beginPath(); c.arc(0, 0, 4.5, 0, 6.283); c.fill();
      c.restore();
    }

    /* headlights */
    c.fillStyle = '#fff4cf';
    c.fillRect(hw - 2.5, -hh + 2, 2.5, 3);
    c.fillRect(hw - 2.5, hh - 5, 2.5, 3);
    /* tail lights */
    c.fillStyle = car.braking ? '#ff5a44' : '#8c2b22';
    c.fillRect(-hw, -hh + 2, 2, 3);
    c.fillRect(-hw, hh - 5, 2, 3);

    c.restore();
  };

  G.drawPed = function (c, p, t) {
    var bob = Math.sin(p.phase * 2) * 0.6;
    c.save();
    c.translate(p.x, p.y + bob);
    c.fillStyle = 'rgba(0,0,0,0.35)';
    c.beginPath(); c.ellipse(0, 4, 4.5, 2.2, 0, 0, 6.283); c.fill();

    var walk = Math.sin(p.phase * 2) > 0;
    /* legs */
    c.fillStyle = p.pants;
    c.fillRect(-2.6, 0, 2.2, walk ? 4 : 3);
    c.fillRect(0.5, 0, 2.2, walk ? 3 : 4);
    /* torso */
    c.fillStyle = p.shirt;
    c.fillRect(-3, -5.5, 6, 6);
    /* arms */
    c.fillStyle = p.skin;
    c.fillRect(-4, -5, 1.4, 4);
    c.fillRect(2.6, -5, 1.4, 4);
    /* head */
    c.fillStyle = p.skin;
    c.fillRect(-2.2, -9.4, 4.4, 4.2);
    /* hair */
    c.fillStyle = 'rgba(20,18,16,0.85)';
    c.fillRect(-2.2, -9.8, 4.4, 1.8);
    c.restore();
  };

  G.drawPlayer = function (c, p, t) {
    var bob = Math.sin(p.phase * 2) * 0.7;
    c.save();
    c.translate(p.x, p.y + bob);
    c.fillStyle = 'rgba(0,0,0,0.4)';
    c.beginPath(); c.ellipse(0, 4.5, 5, 2.4, 0, 0, 6.283); c.fill();

    var walk = Math.sin(p.phase * 2) > 0;
    c.fillStyle = '#232a35';
    c.fillRect(-2.8, 0, 2.4, walk ? 4.4 : 3.2);
    c.fillRect(0.6, 0, 2.4, walk ? 3.2 : 4.4);
    /* jacket */
    c.fillStyle = p.shirt;
    c.fillRect(-3.4, -6, 6.8, 6.4);
    c.fillStyle = 'rgba(0,0,0,0.25)';
    c.fillRect(-3.4, -6, 1.4, 6.4);
    /* arms */
    c.fillStyle = p.shirt;
    c.fillRect(-4.6, -5.4, 1.6, 4.2);
    c.fillRect(3, -5.4, 1.6, 4.2);
    /* head */
    c.fillStyle = '#d8a071';
    c.fillRect(-2.3, -10, 4.6, 4.4);
    /* cap */
    c.fillStyle = '#1c232c';
    c.fillRect(-2.6, -10.6, 5.2, 2.2);
    c.fillRect(-2.6, -8.8, 5.2, 0.8);
    /* gun + muzzle flash, pointed where he aims */
    if (p.flash > 0) {
      c.save();
      c.rotate(p.heading);
      c.fillStyle = 'rgba(255,240,180,' + Math.min(1, p.flash * 11).toFixed(2) + ')';
      c.beginPath();
      c.moveTo(5.5, -2.4); c.lineTo(14, -4.6); c.lineTo(11.4, -2.4); c.lineTo(14, -0.2);
      c.closePath(); c.fill();
      c.fillStyle = 'rgba(255,190,90,' + (Math.min(1, p.flash * 9) * 0.6).toFixed(2) + ')';
      c.beginPath(); c.arc(6, -2.4, 3, 0, 6.283); c.fill();
      c.restore();
    }
    c.restore();
  };

})(window.G = window.G || {});
