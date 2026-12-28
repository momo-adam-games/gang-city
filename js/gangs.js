/* مدينة الجريمة — gangs, territories, crew, combat */
(function (G) {
  'use strict';

  var ZONE_NAMES = ['الميناء', 'وسط البلد', 'الحرفيين', 'الحدائق', 'المصنع', 'الشمالية'];
  var GANG_DEF = [
    { name: 'عصابة الحديد', color: '#c0392b', light: '#e05a4a', dark: '#7b241b' },
    { name: 'عصابة النور', color: '#8e44ad', light: '#a666c4', dark: '#5a2a6e' },
    { name: 'عصابة الكوبرا', color: '#1f9e7a', light: '#3ec79f', dark: '#12604a' }
  ];
  var OWNER = [0, 1, 2, 0, 1, 2];
  var YOU = { name: 'عصابتك', color: '#ffcf6a', light: '#ffe6a8', dark: '#a8801f' };

  var zones = [], enemies = [], crew = [], bullets = [], marks = [], bulletSeq = 0;
  var incomeTimer = 0;
  var MAP = 1600;
  var MAX_CREW = 4;
  var CREW_COST = 300;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }

  G.GANG_DEF = GANG_DEF;
  G.YOU = YOU;
  G.crewCost = CREW_COST;
  G.maxCrew = MAX_CREW;

  G.initGangs = function (W, saved) {
    MAP = G.MAP_PX;
    zones.length = 0; enemies.length = 0; crew.length = 0; bullets.length = 0; marks.length = 0;
    incomeTimer = 0;
    var cols = 3, rows = 2;
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var id = r * cols + c;
        zones.push({
          id: id, name: ZONE_NAMES[id], gang: OWNER[id], owner: 'gang',
          x0: Math.floor(c * MAP / cols), y0: Math.floor(r * MAP / rows),
          x1: Math.floor((c + 1) * MAP / cols), y1: Math.floor((r + 1) * MAP / rows)
        });
      }
    }
    if (saved && saved.zones) {
      for (var i = 0; i < zones.length; i++) {
        if (saved.zones.indexOf(zones[i].id) >= 0) zones[i].owner = 'you';
      }
    }
    for (var z = 0; z < zones.length; z++) {
      if (zones[z].owner === 'gang') spawnZoneEnemies(W, zones[z]);
    }
    if (saved && saved.crew) {
      for (var k = 0; k < saved.crew; k++) spawnCrew(W, G.player.x + 16 * (k + 1), G.player.y + 14);
    }
  };

  function spawnZoneEnemies(W, zone) {
    var n = 5, tries = 0;
    while (n > 0 && tries < 400) {
      tries++;
      var x = zone.x0 + 40 + Math.random() * (zone.x1 - zone.x0 - 80);
      var y = zone.y0 + 40 + Math.random() * (zone.y1 - zone.y0 - 80);
      if (G.circleBlocked(W, x, y, 8)) continue;
      enemies.push({
        x: x, y: y, hp: 40, maxHp: 40, zone: zone.id, gang: zone.gang,
        heading: Math.random() * 6.28, phase: Math.random() * 6.28,
        cool: Math.random() * 1.2, wander: 0, tx: x, ty: y, hit: 0, dead: 0
      });
      n--;
    }
  }

  function freeSpot(W, x, y) {
    var tries = 0;
    while (tries < 60 && G.circleBlocked(W, x, y, 6)) {
      var a = Math.random() * 6.283, r = 10 + Math.random() * 26;
      x = x + Math.cos(a) * r; y = y + Math.sin(a) * r;
      tries++;
    }
    return { x: x, y: y };
  }

  function spawnCrew(W, x, y) {
    var sp = freeSpot(W, x, y);
    x = sp.x; y = sp.y;
    crew.push({
      x: x, y: y, hp: 60, maxHp: 60, heading: 0, phase: Math.random() * 6.28,
      cool: Math.random() * 0.8, hit: 0, dead: 0
    });
  }

  G.gangsZoneAt = function (x, y) {
    for (var i = 0; i < zones.length; i++) {
      var z = zones[i];
      if (x >= z.x0 && x < z.x1 && y >= z.y0 && y < z.y1) return z;
    }
    return null;
  };

  function zoneOf(id) {
    for (var i = 0; i < zones.length; i++) if (zones[i].id === id) return zones[i];
    return null;
  }

  function zoneAt(x, y) {
    for (var i = 0; i < zones.length; i++) {
      var z = zones[i];
      if (x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1) return z;
    }
    return null;
  }

  function enemiesInZone(id) {
    var n = 0;
    for (var i = 0; i < enemies.length; i++) {
      if (enemies[i].dead) continue;
      if (enemies[i].zone === id) n++;
    }
    return n;
  }

  G.gangsOwnedCount = function () {
    var n = 0;
    for (var i = 0; i < zones.length; i++) if (zones[i].owner === 'you') n++;
    return n;
  };

  G.gangsIncome = function () { return 20 * G.gangsOwnedCount(); };

  /* ---------------- combat helpers ---------------- */

  function alertNear(x, y, radius) {
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (e.dead) continue;
      if (dist(e.x, e.y, x, y) < radius) { e.alert = 3.5; e.ax = x; e.ay = y; }
    }
  }

  function shootFrom(from, target, team, spread) {
    var a = Math.atan2(target.y - from.y, target.x - from.x) + (Math.random() - 0.5) * spread;
    from.flash = 0.09;
    from.heading = a;
    bullets.push({
      id: ++bulletSeq, owner: from,
      x: from.x + Math.cos(a) * 8, y: from.y + Math.sin(a) * 8,
      vx: Math.cos(a) * 210, vy: Math.sin(a) * 210,
      life: 1.3, dmg: team === 'gang' ? 5 : 12, team: team
    });
    if (G.sfx && dist(from.x, from.y, G.player.x, G.player.y) < 560) G.sfx('shot');
  }

  function moveEnt(W, e, tx, ty, step) {
    var a = Math.atan2(ty - e.y, tx - e.x);
    var nx = e.x + Math.cos(a) * step, ny = e.y + Math.sin(a) * step;
    var moved = false;
    if (!G.circleBlocked(W, nx, e.y, 5)) { e.x = nx; moved = true; }
    if (!G.circleBlocked(W, e.x, ny, 5)) { e.y = ny; moved = true; }
    if (!moved) {
      /* slide along the wall instead of getting stuck */
      var side = (e.slide || 1);
      if (Math.random() < 0.02) e.slide = -side;
      var pa = a + side * 1.4;
      var sx2 = e.x + Math.cos(pa) * step, sy2 = e.y + Math.sin(pa) * step;
      if (!G.circleBlocked(W, sx2, e.y, 5)) { e.x = sx2; moved = true; }
      else if (!G.circleBlocked(W, e.x, sy2, 5)) { e.y = sy2; moved = true; }
    }
    e.heading = a;
  }

  function hasLine(W, x0, y0, x1, y1) {
    var dx = x1 - x0, dy = y1 - y0;
    var len = Math.sqrt(dx * dx + dy * dy);
    if (len < 4) return true;
    var steps = Math.ceil(len / 9);
    for (var i = 1; i < steps; i++) {
      var t = i / steps;
      if (G.circleBlocked(W, x0 + dx * t, y0 + dy * t, 1)) return false;
    }
    return true;
  }

  function nearestFoe(W, from, list) {
    var best = null, bd = 1e9;
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (o.dead) continue;
      var d = dist(from.x, from.y, o.x, o.y);
      if (d < bd) { bd = d; best = o; }
    }
    return best && bd < 210 ? { e: best, d: bd } : null;
  }

  /* ---------------- update ---------------- */

  G.gangsUpdate = function (dt, t) {
    var W = G.world, player = G.player, S = G.S, i, e;

    /* enemies */
    var invZone = player.car ? null : zoneAt(player.x, player.y);
    for (i = 0; i < enemies.length; i++) {
      e = enemies[i];
      if (e.dead) { e.dead += dt; continue; }
      e.hit = Math.max(0, e.hit - dt);
      e.flash = Math.max(0, (e.flash || 0) - dt);
      e.phase += dt * 4;

      /* gunfire within earshot pulls them in */
      if (e.alert > 0) {
        e.alert -= dt;
        if (dist(e.x, e.y, e.ax, e.ay) > 24) moveEnt(W, e, e.ax, e.ay, 62 * dt);
      }

      var target = null, bd = 1e9;
      if (!G.gangsCalm) {
        var dp = dist(e.x, e.y, player.x, player.y);
        /* inside his zone every defender converges: no hiding in a far corner */
        var invaded = invZone && invZone.id === e.zone;
        if (dp < 165 || (invaded && dp < 720)) { target = player; bd = dp; }
      }
      if (!G.gangsCalm) {
        for (var c = 0; c < crew.length; c++) {
          if (crew[c].dead) continue;
          var dc = dist(e.x, e.y, crew[c].x, crew[c].y);
          if (dc < 165 && dc < bd) { target = crew[c]; bd = dc; }
        }
      }

      if (target) {
        e.heading = Math.atan2(target.y - e.y, target.x - e.x);
        e.cool -= dt;
        /* he only fires with a clear line, and he settles his aim while he has you */
        var los = hasLine(W, e.x, e.y, target.x, target.y);
        e.aim = los ? Math.min(1, (e.aim === undefined ? 0.2 : e.aim) + dt * 1.5)
                    : Math.max(0, (e.aim || 0) - dt * 2);
        if (e.cool <= 0 && bd < 260 && los) {
          /* first shot is loose, then the spread tightens on you */
          shootFrom(e, target, 'gang', 0.34 - 0.28 * e.aim);
          e.alert = 0;
          e.ax = target.x; e.ay = target.y;
          e.cool = 0.85 + Math.random() * 0.45;
        }
        if (bd > 78) {
          moveEnt(W, e, target.x, target.y, 46 * dt);
          /* wedged behind a building: he cannot reach you, you cannot hit him.
             Slip him round the corner so the fight always resolves. */
          if (e.lastD === undefined || bd < e.lastD - 10) { e.lastD = bd; e.stuck = 0; }
          else {
            e.stuck = (e.stuck || 0) + dt;
            if (e.stuck > 2.0 && bd > 90) {
              var fa = Math.random() * 6.283;
              var fp = freeSpot(W, player.x + Math.cos(fa) * 100, player.y + Math.sin(fa) * 100);
              e.x = fp.x; e.y = fp.y; e.stuck = 0; e.lastD = undefined;
            }
          }
        } else { e.stuck = 0; e.lastD = undefined; }
      } else {
        e.wander -= dt;
        if (e.wander <= 0) {
          var z = zoneOf(e.zone);
          e.tx = z.x0 + 30 + Math.random() * (z.x1 - z.x0 - 60);
          e.ty = z.y0 + 30 + Math.random() * (z.y1 - z.y0 - 60);
          e.wander = 2.5 + Math.random() * 3;
        }
        if (dist(e.x, e.y, e.tx, e.ty) > 12) moveEnt(W, e, e.tx, e.ty, 26 * dt);
      }
    }

    /* crew */
    for (i = 0; i < crew.length; i++) {
      var m = crew[i];
      if (m.dead) { m.dead += dt; continue; }
      m.hit = Math.max(0, m.hit - dt);
      m.flash = Math.max(0, (m.flash || 0) - dt);
      m.phase += dt * 5;

      var foe = G.gangsCalm ? null : nearestFoe(W, m, enemies);
      if (foe && foe.d < 130) {
        m.heading = Math.atan2(foe.e.y - m.y, foe.e.x - m.x);
        m.cool -= dt;
        if (m.cool <= 0) { shootFrom(m, foe.e, 'player', 0.16); m.cool = 0.75 + Math.random() * 0.3; }
        if (foe.d > 60) moveEnt(W, m, foe.e.x, foe.e.y, 58 * dt);
      } else {
        var px = player.car ? player.car.x : player.x;
        var py = player.car ? player.car.y : player.y;
        var dd = dist(m.x, m.y, px, py);
        if (dd > 230) {
          /* catch up if left far behind or stuck behind buildings */
          var sp2 = freeSpot(W, px + 16, py + 14);
          m.x = sp2.x; m.y = sp2.y;
        } else if (dd > 46) {
          var step = Math.min(110, 60 + dd * 0.7) * dt;
          moveEnt(W, m, px, py, step);
          /* wedged behind a building? watch progress toward the player, not motion */
          if (m.lastD === undefined || dd < m.lastD - 6) { m.lastD = dd; m.stuck = 0; }
          else {
            m.stuck = (m.stuck || 0) + dt;
            if (m.stuck > 1.3 && dd > 120) {
              var sp3 = freeSpot(W, px + 16, py + 14);
              m.x = sp3.x; m.y = sp3.y; m.stuck = 0; m.lastD = undefined;
            }
          }
        } else {
          m.stuck = 0; m.lastD = undefined;
        }
      }
    }

    /* player shooting */
    if (G.inputState && G.inputState.fire && !player.car) {
      S.fireCool = (S.fireCool || 0) - dt;
      if (S.fireCool <= 0) {
        var tgt = nearestFoe(W, player, enemies);
        if (tgt) {
          shootFrom(player, tgt.e, 'player', 0.1);
          alertNear(player.x, player.y, 330);
          player.heading = Math.atan2(tgt.e.y - player.y, tgt.e.x - player.x);
          S.fireCool = 0.3;
        } else {
          shootFrom(player, { x: player.x + Math.cos(player.heading) * 40, y: player.y + Math.sin(player.heading) * 40 }, 'player', 0.05);
          S.fireCool = 0.42;
        }
      }
    } else {
      S.fireCool = Math.max(0, (S.fireCool || 0) - dt);
    }

    /* bullets */
    for (i = bullets.length - 1; i >= 0; i--) {
      var b = bullets[i];
      b.life -= dt;
      b.x += b.vx * dt; b.y += b.vy * dt;
      var gone = b.life <= 0, hitWall = false;
      if (!gone && G.circleBlocked(W, b.x, b.y, 1)) { gone = true; hitWall = true; }
      if (hitWall && marks.length < 70) marks.push({ x: b.x, y: b.y, t: 1 });
      if (!gone) {
        if (b.team === 'gang') {
          if (!player.car && dist(b.x, b.y, player.x, player.y) < 8) {
            S.health -= b.dmg; gone = true;
            player.hurt = 0.3;
            if (G.sfx) G.sfx('hurt');
            if (G.onPlayerHit) G.onPlayerHit();
          } else if (player.car && dist(b.x, b.y, player.car.x, player.car.y) < 15) {
            S.health -= b.dmg * 0.6; gone = true;
            player.hurt = 0.25; player.car.hit = 0.2;
            if (G.onPlayerHit) G.onPlayerHit();
          } else {
            for (var q = 0; q < crew.length; q++) {
              if (crew[q].dead) continue;
              if (dist(b.x, b.y, crew[q].x, crew[q].y) < 8) {
                crew[q].hp -= b.dmg; crew[q].hit = 0.25; gone = true;
                if (crew[q].hp <= 0 && !crew[q].dead) {
                  crew[q].dead = 0.001;
                  if (G.toast) G.toast('فرد من عصابتك مات', 'bad');
                }
                break;
              }
            }
          }
        } else {
          for (var w2 = 0; w2 < enemies.length; w2++) {
            var en = enemies[w2];
            if (en.dead) continue;
            if (dist(b.x, b.y, en.x, en.y) < 9) {
              en.hp -= b.dmg; en.hit = 0.22; gone = true;
              if (en.hp <= 0 && !en.dead) {
                en.dead = 0.001;
                S.kills = (S.kills || 0) + 1;
                if (G.toast) G.toast('فرد من ' + GANG_DEF[en.gang].name + ' وقع', 'good');
              }
              break;
            }
          }
        }
      }
      if (gone) bullets.splice(i, 1);
    }

    /* cleanup dead */
    for (i = enemies.length - 1; i >= 0; i--) if (enemies[i].dead > 3) enemies.splice(i, 1);
    for (i = crew.length - 1; i >= 0; i--) if (crew[i].dead > 3) crew.splice(i, 1);

    /* territory capture */
    var pz = G.gangsZoneAt(player.car ? player.car.x : player.x, player.car ? player.car.y : player.y);
    if (pz && pz.owner === 'gang' && enemiesInZone(pz.id) === 0) {
      pz.owner = 'you';
      if (G.toast) G.toast('المنطقة بقت بتاعتك: ' + pz.name, 'good');
      if (G.saveGame) G.saveGame();
    }

    /* income */
    incomeTimer += dt;
    if (incomeTimer >= 30) {
      incomeTimer -= 30;
      var n = G.gangsOwnedCount();
      if (n > 0) {
        S.money += 20 * n;
        if (G.toast) G.toast('+' + (20 * n) + ' جنيه دخل المناطق', 'good');
      }
    }
  };

  G.gangsRecruit = function () {
    if (crew.filter(function (c) { return !c.dead; }).length >= MAX_CREW) {
      if (G.toast) G.toast('معاك ' + MAX_CREW + ' أفراد خلاص', 'bad');
      return false;
    }
    if (G.S.money < CREW_COST) {
      if (G.toast) G.toast('محتاج ' + CREW_COST + ' جنيه تجيب فرد', 'bad');
      return false;
    }
    G.S.money -= CREW_COST;
    var px = G.player.car ? G.player.car.x : G.player.x;
    var py = G.player.car ? G.player.car.y : G.player.y;
    spawnCrew(G.world, px + 18, py + 16);
    if (G.toast) G.toast('فرد جديد انضم لعصابتك', 'good');
    if (G.saveGame) G.saveGame();
    return true;
  };

  G.gangsEnemiesRef = function () { return enemies; };

  G.gangsCapture = function (id) {
    var z = zoneOf(id);
    if (!z) return false;
    z.owner = 'you';
    for (var i = enemies.length - 1; i >= 0; i--) if (enemies[i].zone === id) enemies.splice(i, 1);
    return true;
  };

  G.freeSpotTest = function (x, y) { return freeSpot(G.world, x, y); };

  G.gangsHasLine = function (x0, y0, x1, y1) { return hasLine(G.world, x0, y0, x1, y1); };
  G.gangsBullets = function () { return bullets; };
  G.gangsEnemiesRef2 = function () { return enemies; };

  G.gangsZoneRect = function (id) {
    for (var i = 0; i < zones.length; i++) if (zones[i].id === id) return zones[i];
    return null;
  };

  G.gangsState = function () {
    return {
      crew: crew.filter(function (c) { return !c.dead; }).map(function (c) { return { x: Math.round(c.x), y: Math.round(c.y), hp: Math.round(c.hp) }; }),
      enemies: enemies.filter(function (e) { return !e.dead; }).length,
      zones: zones.map(function (z) { return { id: z.id, name: z.name, owner: z.owner, left: enemiesInZone(z.id) }; })
    };
  };

  G.gangsSaveData = function () {
    var z = [];
    for (var i = 0; i < zones.length; i++) if (zones[i].owner === 'you') z.push(zones[i].id);
    return { zones: z, crew: crew.filter(function (c) { return !c.dead; }).length };
  };

  G.gangsHud = function () {
    var px = G.player.car ? G.player.car.x : G.player.x;
    var py = G.player.car ? G.player.car.y : G.player.y;
    var z = G.gangsZoneAt(px, py);
    return {
      zone: z,
      left: z ? enemiesInZone(z.id) : 0,
      owned: G.gangsOwnedCount(),
      income: G.gangsIncome(),
      crew: crew.filter(function (c) { return !c.dead; }).length
    };
  };

  /* ---------------- drawing ---------------- */

  G.gangsDrawZones = function (ctx, cam, vw, vh, t) {
    for (var i = 0; i < zones.length; i++) {
      var z = zones[i];
      if (z.x1 < cam.x - 20 || z.x0 > cam.x + vw + 20 || z.y1 < cam.y - 20 || z.y0 > cam.y + vh + 20) continue;
      var col = z.owner === 'you' ? YOU.color : GANG_DEF[z.gang].color;
      ctx.save();
      ctx.globalAlpha = z.owner === 'you' ? 0.11 : 0.09;
      ctx.fillStyle = col;
      ctx.fillRect(z.x0, z.y0, z.x1 - z.x0, z.y1 - z.y0);
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([10, 8]);
      ctx.strokeRect(z.x0 + 1, z.y0 + 1, z.x1 - z.x0 - 2, z.y1 - z.y0 - 2);
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.85;
      ctx.font = 'bold 9px Cairo, Tahoma, sans-serif';
      ctx.textAlign = 'center';
      var label = z.name + ' · ' + (z.owner === 'you' ? 'عصابتك' : GANG_DEF[z.gang].name);
      var w = ctx.measureText(label).width + 12;
      var cx = (z.x0 + z.x1) / 2, cy = z.y0 + 16;
      ctx.fillStyle = 'rgba(8,11,15,0.72)';
      G.roundRect(ctx, cx - w / 2, cy - 9, w, 14, 4); ctx.fill();
      ctx.fillStyle = col;
      ctx.fillText(label, cx, cy + 1);
      ctx.textAlign = 'left';
      ctx.restore();
    }
  };

  function drawFighter(ctx, e, color, t, isCrew) {
    var fade = e.dead ? Math.max(0, 1 - e.dead / 3) : 1;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(e.x, e.y);
    if (e.dead) ctx.rotate(Math.min(1.4, e.dead * 1.6));
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath(); ctx.ellipse(0, 4, 5, 2.4, 0, 0, 6.283); ctx.fill();
    var walk = Math.sin(e.phase) > 0;
    ctx.fillStyle = '#232a35';
    ctx.fillRect(-2.8, 0, 2.4, walk ? 4.2 : 3.2);
    ctx.fillRect(0.6, 0, 2.4, walk ? 3.2 : 4.2);
    ctx.fillStyle = e.hit > 0 ? '#ffffff' : color;
    ctx.fillRect(-3.4, -6, 6.8, 6.4);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(-3.4, -6, 1.6, 6.4);
    /* gun */
    ctx.fillStyle = '#20242b';
    ctx.fillRect(2.6, -4.4, 6, 1.8);
    /* muzzle flash */
    if (!e.dead && e.flash > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, e.flash * 11);
      ctx.fillStyle = '#ffe9a8';
      ctx.beginPath();
      ctx.moveTo(8.6, -3.5);
      ctx.lineTo(15.5, -5.6);
      ctx.lineTo(13.2, -3.5);
      ctx.lineTo(15.5, -1.4);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,190,90,0.55)';
      ctx.beginPath(); ctx.arc(9, -3.5, 3.4, 0, 6.283); ctx.fill();
      ctx.restore();
    }
    /* head */
    ctx.fillStyle = e.hit > 0 ? '#ffffff' : '#d8a071';
    ctx.fillRect(-2.3, -10, 4.6, 4.4);
    ctx.fillStyle = isCrew ? '#1c232c' : GANG_DEF[e.gang] ? GANG_DEF[e.gang].dark : '#1c232c';
    ctx.fillRect(-2.6, -10.6, 5.2, 2.2);
    /* hp bar */
    if (!e.dead && e.hp < e.maxHp) {
      var w = 12, hpr = Math.max(0, e.hp / e.maxHp);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(-w / 2, -15, w, 2.2);
      ctx.fillStyle = isCrew ? '#7ce08a' : '#e05a4a';
      ctx.fillRect(-w / 2, -15, w * hpr, 2.2);
    }
    ctx.restore();
  }

  G.gangsPushEntities = function (push, t, ctx) {
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      push({ y: e.y, f: (function (en) {
        return function () { drawFighter(ctx, en, GANG_DEF[en.gang].color, t, false); };
      })(e) });
    }
    for (var c = 0; c < crew.length; c++) {
      var m = crew[c];
      push({ y: m.y, f: (function (mm) {
        return function () { drawFighter(ctx, mm, YOU.color, t, true); };
      })(m) });
    }
  };

  G.gangsDrawBullets = function (ctx, dt) {
    ctx.save();
    /* bullet holes on the walls */
    for (var k = marks.length - 1; k >= 0; k--) {
      var mk = marks[k];
      mk.t -= (dt || 0.016) * 0.35;
      if (mk.t <= 0) { marks.splice(k, 1); continue; }
      ctx.globalAlpha = Math.min(0.75, mk.t);
      ctx.fillStyle = '#1a1d22';
      ctx.fillRect(mk.x - 1.5, mk.y - 1.5, 3, 3);
      ctx.globalAlpha = Math.min(0.5, mk.t) * 0.8;
      ctx.fillStyle = '#8a7a5a';
      ctx.fillRect(mk.x - 0.7, mk.y - 0.7, 1.4, 1.4);
    }
    ctx.globalAlpha = 1;
    for (var i = 0; i < bullets.length; i++) {
      var b = bullets[i];
      ctx.strokeStyle = b.team === 'gang' ? 'rgba(255,150,90,0.95)' : 'rgba(255,235,150,0.95)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - b.vx * 0.030, b.y - b.vy * 0.030);
      ctx.stroke();
      ctx.fillStyle = '#fff6d0';
      ctx.fillRect(b.x - 1, b.y - 1, 2, 2);
    }
    ctx.restore();
  };

  G.gangsMinimap = function (ctx, k) {
    for (var i = 0; i < zones.length; i++) {
      var z = zones[i];
      var col = z.owner === 'you' ? YOU.color : GANG_DEF[z.gang].color;
      ctx.globalAlpha = 0.30;
      ctx.fillStyle = col;
      ctx.fillRect(z.x0 * k, z.y0 * k, (z.x1 - z.x0) * k, (z.y1 - z.y0) * k);
      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = col;
      ctx.lineWidth = 0.8;
      ctx.strokeRect(z.x0 * k, z.y0 * k, (z.x1 - z.x0) * k, (z.y1 - z.y0) * k);
    }
    ctx.globalAlpha = 1;
  };

  G.gangsDrawEnemyDots = function (ctx, k, cam, vw, vh) {
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (e.dead) continue;
      ctx.fillStyle = GANG_DEF[e.gang].color;
      ctx.fillRect(e.x * k - 1, e.y * k - 1, 2, 2);
    }
    for (var c = 0; c < crew.length; c++) {
      if (crew[c].dead) continue;
      ctx.fillStyle = YOU.color;
      ctx.fillRect(crew[c].x * k - 1, crew[c].y * k - 1, 2, 2);
    }
  };

})(window.G = window.G || {});
