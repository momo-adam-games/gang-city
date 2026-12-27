/* مدينة الجريمة — world generation, static art, collision */
(function (G) {
  'use strict';

  var TILE = 16, ROAD_W = 5, BLOCK = 14, PITCH = 19, NBLK = 5;
  var GRID = NBLK * PITCH + ROAD_W;
  var MAP_PX = GRID * TILE;
  var ROAD_HALF = (ROAD_W * TILE) / 2;
  var LANE = 20;
  var SIDEWALK = 32;

  G.TILE = TILE; G.ROAD_HALF = ROAD_HALF; G.LANE = LANE; G.MAP_PX = MAP_PX;
  G.NBLK = NBLK; G.SIDEWALK = SIDEWALK; G.ROAD_W = ROAD_W;

  G.roadCenter = function (i) { return i * PITCH * TILE + ROAD_HALF; };
  G.blockRect = function (bi, bj) {
    return { x: (bi * PITCH + ROAD_W) * TILE, y: (bj * PITCH + ROAD_W) * TILE, w: BLOCK * TILE, h: BLOCK * TILE };
  };

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  G.mulberry32 = mulberry32;
  function pick(arr, rnd) { return arr[Math.floor(rnd() * arr.length) % arr.length]; }
  function rr(a, b, rnd) { return a + rnd() * (b - a); }

  var ROOFS = ['#4b515a', '#535a63', '#464c55', '#585f69', '#4f565f', '#5d646e'];
  var WALLS = ['#767d89', '#867e70', '#877661', '#6d7986', '#93846f', '#66717e', '#9a8b74'];
  var CAR_COLORS = ['#a8332c', '#2f5ab4', '#cfcfc6', '#2f8f8a', '#6b3fa0', '#b8762a', '#8a8f96', '#2b7a3f', '#39404a', '#c2444a'];

  var KINDS = [
    { k: 'sedan', w: 26, h: 13, v: 240 },
    { k: 'taxi', w: 26, h: 13, v: 300 },
    { k: 'van', w: 33, h: 15, v: 430 },
    { k: 'sport', w: 26, h: 12, v: 690 },
    { k: 'pickup', w: 30, h: 14, v: 360 }
  ];

  /* ------------------------------------------------------------------ */
  /* generation                                                          */
  /* ------------------------------------------------------------------ */

  var TYPE_MAP = {
    '0,0': 'warehouse', '2,0': 'lot', '4,0': 'wash',
    '2,1': 'park', '4,1': 'buildings', '1,2': 'buildings', '3,2': 'buildings',
    '2,3': 'lot', '0,3': 'buildings', '4,3': 'buildings',
    '0,4': 'buildings', '2,4': 'buildings', '4,4': 'chop'
  };

  G.genWorld = function (seed) {
    var rnd = mulberry32(seed || 20261227);
    var W = { solids: [], blocks: [], lights: [], glows: [], trees: [], parked: [], spots: {}, drops: [] };

    for (var bj = 0; bj < NBLK; bj++) {
      for (var bi = 0; bi < NBLK; bi++) {
        var rect = G.blockRect(bi, bj);
        var type = TYPE_MAP[bi + ',' + bj] || 'buildings';
        var blk = { bi: bi, bj: bj, rect: rect, type: type, buildings: [], extras: [] };
        var inner = { x: rect.x + SIDEWALK, y: rect.y + SIDEWALK, w: rect.w - SIDEWALK * 2, h: rect.h - SIDEWALK * 2 };

        if (type === 'buildings') genBuildings(W, blk, inner, rnd);
        else if (type === 'park') genPark(W, blk, inner, rnd);
        else if (type === 'lot') genLot(W, blk, inner, rnd);
        else if (type === 'warehouse') genWarehouse(W, blk, inner, rnd);
        else if (type === 'wash') genWash(W, blk, inner, rnd);
        else if (type === 'chop') genChop(W, blk, inner, rnd);

        W.blocks.push(blk);
      }
    }

    /* street lights along curbs */
    W.blocks.forEach(function (blk) {
      var r = blk.rect;
      var sides = [
        { x: r.x + 12, y: r.y, v: 1 }, { x: r.x + r.w - 12, y: r.y, v: 1 },
        { x: r.x + 12, y: r.y + r.h, v: 1 }, { x: r.x + r.w - 12, y: r.y + r.h, v: 1 },
        { x: r.x, y: r.y + 12, h: 1 }, { x: r.x + r.w, y: r.y + 12, h: 1 },
        { x: r.x, y: r.y + r.h - 12, h: 1 }, { x: r.x + r.w, y: r.y + r.h - 12, h: 1 }
      ];
      for (var s = 0; s < sides.length; s++) {
        var p = sides[s];
        for (var t = 0; t < 2; t++) {
          var lx = p.x + (p.v ? 0 : 0) + (p.h ? 62 : 0);
          var ly = p.y + (p.v ? 62 : 0);
          if (p.v) { lx = p.x; ly = p.y + (p.y === r.y ? 52 + t * 70 : -52 - t * 70); }
          else { ly = p.y; lx = p.x + (p.x === r.x ? 52 + t * 70 : -52 - t * 70); }
          if (lx < 6 || ly < 6 || lx > MAP_PX - 6 || ly > MAP_PX - 6) continue;
          W.glows.push({ x: lx, y: ly });
        }
      }
    });

    /* traffic light poles */
    for (var j = 0; j <= NBLK; j++) {
      for (var i = 0; i <= NBLK; i++) {
        var cx = G.roadCenter(i), cy = G.roadCenter(j);
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (d) {
          W.lights.push({ x: cx + d[0] * (ROAD_HALF - 5), y: cy + d[1] * (ROAD_HALF - 5), i: i, j: j });
        });
      }
    }

    /* street parking */
    for (var ri = 0; ri <= NBLK; ri++) {
      for (var b = 0; b < NBLK; b++) {
        var br = G.blockRect(b, Math.min(b, NBLK - 1));
        for (var side = -1; side <= 1; side += 2) {
          var x = G.roadCenter(ri) + side * (ROAD_HALF - 9);
          for (var n = 0; n < 3; n++) {
            if (rnd() < 0.78) {
              var yy = br.y + 24 + n * 62 + rr(-8, 8, rnd);
              if (yy > 40 && yy < MAP_PX - 40) addParked(W, x, yy, Math.PI / 2, rnd);
            }
          }
        }
        var br2 = G.blockRect(Math.min(b, NBLK - 1), b);
        for (var side2 = -1; side2 <= 1; side2 += 2) {
          var y2 = G.roadCenter(ri) + side2 * (ROAD_HALF - 9);
          for (var n2 = 0; n2 < 3; n2++) {
            if (rnd() < 0.78) {
              var xx = br2.x + 24 + n2 * 62 + rr(-8, 8, rnd);
              if (xx > 40 && xx < MAP_PX - 40) addParked(W, xx, y2, 0, rnd);
            }
          }
        }
      }
    }

    /* fixed spots */
    var ch = G.blockRect(4, 4);
    W.spots.chop = { x: ch.x + ch.w / 2, y: ch.y + ch.h / 2, r: 56, label: 'تشليح', kind: 'chop' };
    var wh = G.blockRect(0, 0);
    W.spots.unload = { x: wh.x + wh.w / 2, y: wh.y + wh.h - 18, r: 30, label: 'تنزيل بضاعة', kind: 'unload' };
    var wa = G.blockRect(4, 0);
    W.spots.wash = { x: wa.x + wa.w / 2, y: wa.y + wa.h / 2, r: 34, label: 'غسيل عربيات', kind: 'wash' };
    var hq = G.blockRect(1, 2);
    W.spots.hq = { x: hq.x + hq.w / 2, y: hq.y + hq.h - 22, r: 30, label: 'مقر للبيع', kind: 'hq' };
    var dl = G.blockRect(3, 2);
    W.spots.delivery = { x: dl.x + dl.w / 2, y: dl.y + dl.h - 22, r: 30, label: 'مطعم — توصيل', kind: 'delivery' };

    W.drops = [];
    for (var d = 0; d < NBLK; d++) {
      for (var e = 0; e < NBLK; e++) {
        var r2 = G.blockRect(d, e);
        W.drops.push({ x: r2.x + r2.w / 2, y: r2.y + r2.h - 20 });
      }
    }

    /* start position: sidewalk near the middle intersection */
    W.start = { x: G.blockRect(2, 2).x + 14, y: G.blockRect(2, 2).y + 40 };

    buildSolidIndex(W);
    W.mapCanvas = renderStatic(W, seed || 20261227);
    W.minimap = renderMinimap(W);
    W.glowSprite = makeGlow();
    return W;
  };

  function addParked(W, x, y, ang, rnd) {
    var k = pick(KINDS, rnd);
    var col = pick(CAR_COLORS, rnd);
    W.parked.push({
      x: x, y: y, ang: ang, kind: k.k, w: k.w, h: k.h,
      value: Math.round(k.v * rr(0.85, 1.25, rnd)), color: col, taken: false, stolen: false
    });
  }

  function genBuildings(W, blk, inner, rnd) {
    var pat = pick(['two', 'four', 'three', 'two', 'four', 'courtyard'], rnd);
    var parts = [];
    var g = 11;
    if (pat === 'courtyard') {
      var cw = Math.round(inner.w * 0.42), chh = Math.round(inner.h * 0.42);
      var cx0 = inner.x + (inner.w - cw) / 2, cy0 = inner.y + (inner.h - chh) / 2;
      parts.push({ x: inner.x, y: inner.y, w: inner.w, h: cy0 - g - inner.y });
      parts.push({ x: inner.x, y: cy0 + chh + g, w: inner.w, h: inner.y + inner.h - (cy0 + chh + g) });
      parts.push({ x: inner.x, y: cy0, w: cx0 - g - inner.x, h: chh });
      parts.push({ x: cx0 + cw + g, y: cy0, w: inner.x + inner.w - (cx0 + cw + g), h: chh });
    } else if (pat === 'two') {
      var w2 = (inner.w - g) / 2;
      parts.push({ x: inner.x, y: inner.y, w: w2, h: inner.h });
      parts.push({ x: inner.x + w2 + g, y: inner.y, w: w2, h: inner.h });
    } else if (pat === 'four') {
      var hw = (inner.w - g) / 2, hh = (inner.h - g) / 2;
      parts.push({ x: inner.x, y: inner.y, w: hw, h: hh });
      parts.push({ x: inner.x + hw + g, y: inner.y, w: hw, h: hh });
      parts.push({ x: inner.x, y: inner.y + hh + g, w: hw, h: hh });
      parts.push({ x: inner.x + hw + g, y: inner.y + hh + g, w: hw, h: hh });
    } else {
      var topH = Math.round(inner.h * 0.52);
      var bw = (inner.w - g) / 2;
      parts.push({ x: inner.x, y: inner.y, w: inner.w, h: topH });
      parts.push({ x: inner.x, y: inner.y + topH + g, w: bw, h: inner.h - topH - g });
      parts.push({ x: inner.x + bw + g, y: inner.y + topH + g, w: bw, h: inner.h - topH - g });
    }
    parts.forEach(function (p) {
      if (p.w < 26 || p.h < 26) return;
      var b = {
        x: Math.round(p.x), y: Math.round(p.y), w: Math.round(p.w), h: Math.round(p.h),
        fh: Math.round(rr(14, 24, rnd)),
        roof: pick(ROOFS, rnd), wall: pick(WALLS, rnd),
        win: [], roofBits: [], shop: rnd() < 0.45, lit: rnd() < 0.55
      };
      var roofH = b.h - b.fh;
      var rows = Math.max(1, Math.floor(b.fh / 8));
      for (var r = 0; r < rows; r++) {
        for (var x = b.x + 5; x < b.x + b.w - 6; x += 11) {
          b.win.push({ x: x, y: b.y + roofH + 4 + r * 8, w: 5, h: 4, on: rnd() < (b.lit ? 0.72 : 0.34) });
        }
      }
      var roofArea = Math.max(1, b.w * (b.h - b.fh));
      var bits = Math.min(9, Math.floor(2 + roofArea / 900 + rr(0, 2, rnd)));
      for (var q = 0; q < bits; q++) {
        b.roofBits.push({
          x: b.x + rr(6, b.w - 22, rnd), y: b.y + rr(6, Math.max(8, roofH - 20), rnd),
          w: rr(7, 15, rnd), h: rr(6, 13, rnd), t: rnd() < 0.4 ? 'tank' : 'ac'
        });
      }
      blk.buildings.push(b);
      W.solids.push({ x: b.x, y: b.y, w: b.w, h: b.h, kind: 'building' });
    });

    /* street furniture on the sidewalk ring */
    var r = blk.rect;
    var props = ['bin', 'planter', 'hydrant', 'news', 'bin', 'planter', 'dumpster', 'cones', 'cratePile', 'grate'];
    for (var q = 0; q < 6; q++) {
      var side = Math.floor(rnd() * 4);
      var t2 = 24 + rnd() * (r.w - 48);
      var px2, py2;
      if (side === 0) { px2 = r.x + t2; py2 = r.y + 9; }
      else if (side === 1) { px2 = r.x + r.w - 9; py2 = r.y + t2; }
      else if (side === 2) { px2 = r.x + t2; py2 = r.y + r.h - 9; }
      else { px2 = r.x + 9; py2 = r.y + t2; }
      blk.extras.push({ t: pick(props, rnd), x: px2, y: py2 });
    }
    var treeN = 1 + (rnd() < 0.5 ? 1 : 0);
    for (var tn = 0; tn < treeN; tn++) {
      var side3 = Math.floor(rnd() * 4);
      var t3 = 40 + rnd() * (r.w - 80);
      var tx2, ty2;
      if (side3 === 0) { tx2 = r.x + t3; ty2 = r.y + 22; }
      else if (side3 === 1) { tx2 = r.x + r.w - 22; ty2 = r.y + t3; }
      else if (side3 === 2) { tx2 = r.x + t3; ty2 = r.y + r.h - 22; }
      else { tx2 = r.x + 22; ty2 = r.y + t3; }
      blk.extras.push({ t: 'tree', x: tx2, y: ty2, r: 9 + rnd() * 4 });
    }
  }

  function genPark(W, blk, inner, rnd) {
    blk.extras.push({ t: 'grass', x: inner.x, y: inner.y, w: inner.w, h: inner.h });
    for (var i = 0; i < 7; i++) {
      var tx = inner.x + rr(12, inner.w - 12, rnd), ty = inner.y + rr(12, inner.h - 12, rnd);
      blk.extras.push({ t: 'tree', x: tx, y: ty, r: rr(9, 14, rnd) });
      W.trees.push({ x: tx, y: ty, r: rr(9, 14, rnd) });
    }
    blk.extras.push({ t: 'path', x: inner.x, y: inner.y + inner.h / 2 - 7, w: inner.w, h: 14 });
    for (var b = 0; b < 3; b++) blk.extras.push({ t: 'bench', x: inner.x + 24 + b * 48, y: inner.y + inner.h / 2 + 12 });
  }

  function genLot(W, blk, inner, rnd) {
    blk.extras.push({ t: 'asphalt', x: inner.x, y: inner.y, w: inner.w, h: inner.h });
    var rows = 3, cols = 3;
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var px = inner.x + 22 + c * 56, py = inner.y + 22 + r * 56;
        blk.extras.push({ t: 'slot', x: px - 22, y: py - 16, w: 46, h: 32 });
        if (rnd() < 0.85) addParked(W, px, py, Math.PI / 2, rnd);
      }
    }
  }

  function genWarehouse(W, blk, inner, rnd) {
    var b = {
      x: inner.x, y: inner.y, w: inner.w, h: inner.h - 16, fh: 20,
      roof: '#3c4048', wall: '#5c6470', win: [], roofBits: [], shop: false, lit: true
    };
    for (var x = b.x + 8; x < b.x + b.w - 10; x += 16) b.win.push({ x: x, y: b.y + b.h - 14, w: 9, h: 8, on: rnd() < 0.5 });
    b.roofBits.push({ x: b.x + 14, y: b.y + 14, w: 26, h: 18, t: 'ac' });
    b.roofBits.push({ x: b.x + b.w - 44, y: b.y + 22, w: 22, h: 22, t: 'tank' });
    blk.buildings.push(b);
    W.solids.push({ x: b.x, y: b.y, w: b.w, h: b.h, kind: 'building' });
    blk.extras.push({ t: 'dock', x: b.x + b.w / 2 - 26, y: b.y + b.h - 3, w: 52, h: 17 });
    for (var i = 0; i < 5; i++) blk.extras.push({ t: 'crate', x: inner.x + rr(10, inner.w - 24, rnd), y: inner.y + inner.h - rr(4, 14, rnd) });
  }

  function genWash(W, blk, inner, rnd) {
    blk.extras.push({ t: 'asphalt', x: inner.x, y: inner.y, w: inner.w, h: inner.h });
    for (var i = 0; i < 2; i++) {
      blk.extras.push({ t: 'bay', x: inner.x + 18 + i * 78, y: inner.y + 26, w: 62, h: 74 });
    }
    blk.extras.push({ t: 'sign', x: inner.x + 8, y: inner.y + 8, w: 42, h: 12, txt: 'WASH' });
    blk.extras.push({ t: 'water', x: inner.x + 30, y: inner.y + 120, w: 44, h: 22 });
  }

  function genChop(W, blk, inner, rnd) {
    blk.extras.push({ t: 'dirt', x: inner.x, y: inner.y, w: inner.w, h: inner.h });
    for (var i = 0; i < 6; i++) {
      blk.extras.push({
        t: 'wreck', x: inner.x + rr(14, inner.w - 30, rnd), y: inner.y + rr(14, inner.h - 30, rnd),
        ang: rr(0, 3.14, rnd), col: pick(CAR_COLORS, rnd)
      });
    }
    blk.extras.push({ t: 'crane', x: inner.x + inner.w - 44, y: inner.y + 18 });
    blk.extras.push({ t: 'fence', x: inner.x, y: inner.y, w: inner.w, h: inner.h });
  }

  /* ------------------------------------------------------------------ */
  /* static render                                                       */
  /* ------------------------------------------------------------------ */

  function renderStatic(W, seed) {
    var cv = document.createElement('canvas');
    cv.width = MAP_PX; cv.height = MAP_PX;
    var c = cv.getContext('2d');
    var rnd = mulberry32(seed + 7);

    c.fillStyle = '#20242a'; c.fillRect(0, 0, MAP_PX, MAP_PX);

    /* road strips */
    for (var i = 0; i <= NBLK; i++) {
      var rc = G.roadCenter(i);
      c.fillStyle = '#272b32';
      c.fillRect(rc - ROAD_HALF, 0, ROAD_W * TILE, MAP_PX);
      c.fillRect(0, rc - ROAD_HALF, MAP_PX, ROAD_W * TILE);
    }

    /* asphalt texture */
    c.fillStyle = 'rgba(255,255,255,0.02)';
    for (var s = 0; s < 900; s++) {
      var sx = rnd() * MAP_PX, sy = rnd() * MAP_PX;
      c.fillRect(sx, sy, 2 + rnd() * 5, 1 + rnd() * 3);
    }

    /* markings */
    c.save();
    for (var r2 = 0; r2 <= NBLK; r2++) {
      var cc = G.roadCenter(r2);
      /* centre yellow dashes */
      for (var d = 0; d < MAP_PX; d += 26) {
        c.fillStyle = '#9c8438';
        c.fillRect(cc - 1, d, 2, 14);
        c.fillRect(d, cc - 1, 14, 2);
      }
      /* lane dashes */
      c.fillStyle = 'rgba(214,224,236,0.42)';
      for (var d2 = 0; d2 < MAP_PX; d2 += 24) {
        c.fillRect(cc - LANE - 1, d2, 2, 12);
        c.fillRect(cc + LANE - 1, d2, 2, 12);
        c.fillRect(d2, cc - LANE - 1, 12, 2);
        c.fillRect(d2, cc + LANE - 1, 12, 2);
      }
      /* edge lines */
      c.fillStyle = 'rgba(190,205,220,0.16)';
      c.fillRect(cc - ROAD_HALF + 3, 0, 2, MAP_PX);
      c.fillRect(cc + ROAD_HALF - 5, 0, 2, MAP_PX);
      c.fillRect(0, cc - ROAD_HALF + 3, MAP_PX, 2);
      c.fillRect(0, cc + ROAD_HALF - 5, MAP_PX, 2);
    }
    c.restore();

    /* blocks (sidewalk) */
    W.blocks.forEach(function (blk) { drawSidewalk(c, blk.rect, rnd); });

    /* block interiors */
    W.blocks.forEach(function (blk) {
      blk.extras.forEach(function (e) { drawExtra(c, e, rnd); });
      blk.buildings.forEach(function (b) { drawBuilding(c, b, rnd); });
    });

    /* intersections: wipe markings, add crosswalks */
    for (var jj = 0; jj <= NBLK; jj++) {
      for (var ii = 0; ii <= NBLK; ii++) drawIntersection(c, G.roadCenter(ii), G.roadCenter(jj));
    }

    /* street grime, potholes, manholes, weeds */
    drawGrime(c, W, rnd);

    /* street lights + poles */
    W.glows.forEach(function (g) { drawLamp(c, g.x, g.y); });

    /* curb grime */
    c.fillStyle = 'rgba(0,0,0,0.10)';
    for (var k = 0; k < 500; k++) {
      c.beginPath();
      c.arc(rnd() * MAP_PX, rnd() * MAP_PX, 3 + rnd() * 9, 0, 6.283);
      c.fill();
    }
    return cv;
  }


  function isRoad(x, y) {
    for (var i = 0; i <= NBLK; i++) {
      var c = G.roadCenter(i);
      if (Math.abs(x - c) < ROAD_HALF || Math.abs(y - c) < ROAD_HALF) return true;
    }
    return false;
  }

  function drawGrime(c, W, rnd) {
    var i, x, y, r;
    for (i = 0; i < 460; i++) {
      x = 20 + rnd() * (MAP_PX - 40);
      y = 20 + rnd() * (MAP_PX - 40);
      var road = isRoad(x, y);
      if (road) {
        var roll = rnd();
        if (roll < 0.28) {
          r = 2.5 + rnd() * 4;
          c.fillStyle = 'rgba(0,0,0,0.38)';
          c.beginPath(); c.ellipse(x, y, r, r * 0.75, rnd() * 3, 0, 6.283); c.fill();
          c.strokeStyle = 'rgba(150,160,175,0.13)';
          c.lineWidth = 1;
          c.beginPath(); c.ellipse(x, y + 0.6, r, r * 0.75, 0, 0, 6.283); c.stroke();
        } else if (roll < 0.58) {
          var pw = 12 + rnd() * 26, ph = 8 + rnd() * 16;
          c.fillStyle = 'rgba(0,0,0,0.15)';
          c.fillRect(x, y, pw, ph);
          c.strokeStyle = 'rgba(255,255,255,0.035)';
          c.strokeRect(x + 0.5, y + 0.5, pw, ph);
        } else if (roll < 0.72) {
          c.fillStyle = 'rgba(0,0,0,0.35)';
          c.beginPath(); c.arc(x, y, 5, 0, 6.283); c.fill();
          c.fillStyle = '#31353d';
          c.beginPath(); c.arc(x, y, 4, 0, 6.283); c.fill();
          c.strokeStyle = 'rgba(0,0,0,0.45)';
          c.lineWidth = 0.8;
          for (var k = -2; k <= 2; k++) {
            c.beginPath(); c.moveTo(x - 3, y + k); c.lineTo(x + 3, y + k); c.stroke();
          }
        } else {
          c.strokeStyle = 'rgba(0,0,0,0.28)';
          c.lineWidth = 0.8;
          c.beginPath();
          var cx2 = x, cy2 = y;
          c.moveTo(cx2, cy2);
          for (var s2 = 0; s2 < 4; s2++) {
            cx2 += (rnd() - 0.5) * 9; cy2 += (rnd() - 0.5) * 9;
            c.lineTo(cx2, cy2);
          }
          c.stroke();
        }
      } else {
        var roll2 = rnd();
        if (roll2 < 0.36) {
          c.fillStyle = 'rgba(0,0,0,0.13)';
          c.beginPath(); c.arc(x, y, 1.2 + rnd() * 2.6, 0, 6.283); c.fill();
        } else if (roll2 < 0.6) {
          c.fillStyle = 'rgba(70,100,60,0.75)';
          c.fillRect(x, y, 1.4, 2.4);
          c.fillRect(x + 1.6, y + 0.6, 1.2, 1.8);
          c.fillRect(x - 1.2, y + 0.8, 1, 1.6);
        } else if (roll2 < 0.8) {
          c.strokeStyle = 'rgba(0,0,0,0.18)';
          c.lineWidth = 0.7;
          c.beginPath(); c.moveTo(x, y); c.lineTo(x + (rnd() - 0.5) * 14, y + (rnd() - 0.5) * 14); c.stroke();
        } else {
          c.fillStyle = 'rgba(200,190,120,0.10)';
          c.fillRect(x, y, 4 + rnd() * 8, 1.6);
        }
      }
    }
    for (i = 0; i <= NBLK; i++) {
      for (var j = 0; j <= NBLK; j++) {
        if (rnd() > 0.45) continue;
        var cx = G.roadCenter(i), cy = G.roadCenter(j);
        var dir = rnd() < 0.5;
        c.strokeStyle = 'rgba(0,0,0,0.20)';
        c.lineWidth = 2.2;
        for (var t2 = 0; t2 < 2; t2++) {
          c.beginPath();
          if (dir) { c.moveTo(cx - 26 + t2 * 6, cy + ROAD_HALF + 10); c.lineTo(cx - 8 + t2 * 6, cy + ROAD_HALF + 30); }
          else { c.moveTo(cx + ROAD_HALF + 10, cy - 26 + t2 * 6); c.lineTo(cx + ROAD_HALF + 30, cy - 8 + t2 * 6); }
          c.stroke();
        }
      }
    }
    W.blocks.forEach(function (blk) {
      if (blk.type !== 'lot' && blk.type !== 'chop') return;
      for (var q = 0; q < 16; q++) {
        var px = blk.rect.x + 34 + rnd() * (blk.rect.w - 68);
        var py = blk.rect.y + 34 + rnd() * (blk.rect.h - 68);
        c.fillStyle = 'rgba(0,0,0,0.16)';
        c.beginPath(); c.ellipse(px, py, 3 + rnd() * 5, 2 + rnd() * 3, rnd() * 3, 0, 6.283); c.fill();
      }
    });
  }

  function drawSidewalk(c, r, rnd) {
    c.fillStyle = '#3a3e46';
    c.fillRect(r.x, r.y, r.w, r.h);
    /* tiles */
    c.strokeStyle = 'rgba(255,255,255,0.028)';
    c.lineWidth = 1;
    for (var x = r.x; x < r.x + r.w; x += 9) {
      c.beginPath(); c.moveTo(x + 0.5, r.y); c.lineTo(x + 0.5, r.y + r.h); c.stroke();
    }
    for (var y = r.y; y < r.y + r.h; y += 9) {
      c.beginPath(); c.moveTo(r.x, y + 0.5); c.lineTo(r.x + r.w, y + 0.5); c.stroke();
    }
    /* curb */
    c.strokeStyle = '#5a616b'; c.lineWidth = 3;
    c.strokeRect(r.x + 1.5, r.y + 1.5, r.w - 3, r.h - 3);
    c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = 1;
    c.strokeRect(r.x + 4.5, r.y + 4.5, r.w - 9, r.h - 9);
    /* stains */
    c.fillStyle = 'rgba(0,0,0,0.10)';
    for (var i = 0; i < 5; i++) {
      c.beginPath();
      c.arc(r.x + rnd() * r.w, r.y + rnd() * r.h, 4 + rnd() * 10, 0, 6.283);
      c.fill();
    }
  }

  function drawIntersection(c, cx, cy) {
    var h = ROAD_HALF;
    c.fillStyle = '#272b32';
    c.fillRect(cx - h, cy - h, h * 2, h * 2);
    /* crosswalks */
    c.fillStyle = 'rgba(226,234,242,0.72)';
    var i;
    for (i = -h + 5; i < h - 4; i += 11) {
      c.fillRect(cx + i, cy - h - 12, 6, 11);
      c.fillRect(cx + i, cy + h + 1, 6, 11);
      c.fillRect(cx - h - 12, cy + i, 11, 6);
      c.fillRect(cx + h + 1, cy + i, 11, 6);
    }
    /* stop lines */
    c.fillStyle = 'rgba(226,234,242,0.55)';
    c.fillRect(cx - h + 4, cy - h - 15, h - 6, 2);
    c.fillRect(cx + 2, cy + h + 13, h - 6, 2);
    c.fillRect(cx + h + 13, cy - h + 4, 2, h - 6);
    c.fillRect(cx - h - 15, cy + 2, 2, h - 6);
    /* tyre marks */
    c.fillStyle = 'rgba(0,0,0,0.16)';
    c.fillRect(cx - h + 8, cy - 6, h * 2 - 16, 4);
  }

  function drawLamp(c, x, y) {
    c.fillStyle = 'rgba(255,214,150,0.05)';
    c.beginPath(); c.arc(x, y, 17, 0, 6.283); c.fill();
    c.fillStyle = 'rgba(0,0,0,0.45)';
    c.fillRect(x - 1, y - 1, 5, 5);
    c.fillStyle = '#4a5058';
    c.fillRect(x - 2, y - 2, 4, 4);
    c.fillStyle = '#666e78';
    c.fillRect(x - 2, y - 2, 4, 1);
    c.fillStyle = '#ffe0a8';
    c.fillRect(x - 1, y - 1, 2, 2);
  }

  function drawBuilding(c, b, rnd) {
    var roofH = b.h - b.fh;
    /* drop shadow */
    c.fillStyle = 'rgba(0,0,0,0.36)';
    c.fillRect(b.x + 6, b.y + 7, b.w, b.h);
    /* roof */
    c.fillStyle = b.roof;
    c.fillRect(b.x, b.y, b.w, roofH);
    /* gravel texture */
    c.fillStyle = 'rgba(255,255,255,0.055)';
    for (var s1 = 0; s1 < b.w * roofH / 90; s1++) {
      c.fillRect(b.x + 4 + rnd() * (b.w - 8), b.y + 4 + rnd() * Math.max(1, roofH - 8), 2, 2);
    }
    c.fillStyle = 'rgba(0,0,0,0.10)';
    for (var s2 = 0; s2 < b.w * roofH / 110; s2++) {
      c.fillRect(b.x + 4 + rnd() * (b.w - 8), b.y + 4 + rnd() * Math.max(1, roofH - 8), 3, 2);
    }
    /* parapet walkway band */
    c.fillStyle = 'rgba(255,255,255,0.055)';
    c.fillRect(b.x + 3, b.y + 3, b.w - 6, 4);
    c.fillRect(b.x + 3, b.y + roofH - 7, b.w - 6, 4);
    c.fillRect(b.x + 3, b.y + 3, 4, Math.max(2, roofH - 6));
    c.fillRect(b.x + b.w - 7, b.y + 3, 4, Math.max(2, roofH - 6));
    /* tar seams */
    c.fillStyle = 'rgba(0,0,0,0.09)';
    for (var ts = b.x + 16; ts < b.x + b.w - 10; ts += 16) c.fillRect(ts, b.y + 7, 1, Math.max(2, roofH - 14));
    for (var ts2 = b.y + 16; ts2 < b.y + roofH - 10; ts2 += 16) c.fillRect(b.x + 7, ts2, b.w - 14, 1);
    /* roof seams */
    c.fillStyle = 'rgba(0,0,0,0.10)';
    for (var sm = b.x + 22; sm < b.x + b.w - 12; sm += 34) c.fillRect(sm, b.y + 5, 1, Math.max(2, roofH - 10));
    for (var sm2 = b.y + 26; sm2 < b.y + roofH - 12; sm2 += 40) c.fillRect(b.x + 5, sm2, b.w - 10, 1);
    /* parapet */
    c.strokeStyle = 'rgba(255,255,255,0.12)';
    c.lineWidth = 1;
    c.strokeRect(b.x + 1.5, b.y + 1.5, b.w - 3, Math.max(2, roofH - 3));
    c.strokeStyle = 'rgba(0,0,0,0.30)';
    c.strokeRect(b.x + 3.5, b.y + 3.5, b.w - 7, Math.max(2, roofH - 7));
    /* roof props */
    b.roofBits.forEach(function (o) {
      c.fillStyle = 'rgba(0,0,0,0.42)';
      c.fillRect(o.x + 3, o.y + 3, o.w, o.h);
      if (o.t === 'tank') {
        c.fillStyle = '#6a5b46';
        c.fillRect(o.x, o.y, o.w, o.h);
        c.fillStyle = '#8a7558';
        c.beginPath(); c.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w / 2 - 0.5, o.h / 2 - 0.5, 0, 0, 6.283); c.fill();
        c.fillStyle = 'rgba(255,255,255,0.12)';
        c.beginPath(); c.ellipse(o.x + o.w / 2 - 1, o.y + o.h / 2 - 1, o.w / 4, o.h / 4, 0, 0, 6.283); c.fill();
      } else {
        c.fillStyle = '#6e7681';
        c.fillRect(o.x, o.y, o.w, o.h);
        c.fillStyle = 'rgba(255,255,255,0.16)';
        c.fillRect(o.x, o.y, o.w, 1.5);
        c.fillStyle = 'rgba(0,0,0,0.30)';
        c.fillRect(o.x + 1.5, o.y + 2.5, o.w - 3, 1);
      }
    });
    /* satellite dish */
    if (rnd() < 0.5) {
      var dx2 = b.x + 10 + rnd() * Math.max(4, b.w - 26);
      var dy2 = b.y + 10 + rnd() * Math.max(4, roofH - 26);
      c.fillStyle = 'rgba(0,0,0,0.35)';
      c.beginPath(); c.arc(dx2 + 1.5, dy2 + 2, 5, 0, 6.283); c.fill();
      c.fillStyle = '#8b9099';
      c.beginPath(); c.arc(dx2, dy2, 4.5, 0, 6.283); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.20)';
      c.beginPath(); c.arc(dx2 - 1, dy2 - 1, 2, 0, 6.283); c.fill();
    }
    /* roof hatch */
    c.fillStyle = 'rgba(0,0,0,0.28)';
    c.fillRect(b.x + 6, b.y + roofH - 16, 12, 8);
    c.fillStyle = 'rgba(255,255,255,0.10)';
    c.fillRect(b.x + 6, b.y + roofH - 16, 12, 1.5);
    /* facade */
    c.fillStyle = b.wall;
    c.fillRect(b.x, b.y + roofH, b.w, b.fh);
    /* facade depth: top shadow, bottom shade */
    c.fillStyle = 'rgba(0,0,0,0.42)';
    c.fillRect(b.x, b.y + roofH, b.w, 2.5);
    c.fillStyle = 'rgba(0,0,0,0.22)';
    c.fillRect(b.x, b.y + b.h - 2.5, b.w, 2.5);
    /* side shading */
    c.fillStyle = 'rgba(0,0,0,0.18)';
    c.fillRect(b.x, b.y + roofH, 2, b.fh);
    c.fillRect(b.x + b.w - 2, b.y + roofH, 2, b.fh);
    /* balcony rails every other window row */
    if (b.fh > 17) {
      c.fillStyle = 'rgba(0,0,0,0.28)';
      for (var by = b.y + roofH + 12; by < b.y + b.h - 8; by += 15) {
        c.fillRect(b.x + 3, by + 4, b.w - 6, 1.5);
        c.fillStyle = 'rgba(255,255,255,0.07)';
        c.fillRect(b.x + 3, by + 3, b.w - 6, 1);
        c.fillStyle = 'rgba(0,0,0,0.28)';
      }
    }
    /* windows */
    b.win.forEach(function (w) {
      if (w.on) {
        c.fillStyle = 'rgba(255,206,120,0.30)';
        c.fillRect(w.x - 1.5, w.y - 1.5, w.w + 3, w.h + 3);
        c.fillStyle = '#ffd98e';
        c.fillRect(w.x, w.y, w.w, w.h);
        c.fillStyle = 'rgba(255,255,255,0.35)';
        c.fillRect(w.x, w.y, w.w, 1);
      } else {
        c.fillStyle = 'rgba(16,20,26,0.9)';
        c.fillRect(w.x, w.y, w.w, w.h);
        c.fillStyle = 'rgba(140,165,190,0.16)';
        c.fillRect(w.x, w.y, w.w, 1);
      }
    });
    /* outline so the block reads clearly from above */
    c.strokeStyle = 'rgba(0,0,0,0.55)';
    c.lineWidth = 1;
    c.strokeRect(b.x - 0.5, b.y - 0.5, b.w + 1, b.h + 1);
    c.strokeStyle = 'rgba(255,255,255,0.07)';
    c.beginPath();
    c.moveTo(b.x + 0.5, b.y + b.h);
    c.lineTo(b.x + 0.5, b.y + 0.5);
    c.lineTo(b.x + b.w, b.y + 0.5);
    c.stroke();
    /* ground floor shop / door */
    if (b.shop) {
      var dw = Math.min(34, b.w - 14);
      var dx = b.x + (b.w - dw) / 2;
      var dy = b.y + b.h - 10;
      c.fillStyle = 'rgba(255,200,120,0.22)';
      c.fillRect(dx - 2, dy - 2, dw + 4, 12);
      c.fillStyle = '#1d232b';
      c.fillRect(dx, dy, dw, 10);
      c.fillStyle = 'rgba(255,214,140,0.6)';
      c.fillRect(dx + 2, dy + 1, dw - 4, 5);
      /* awning */
      c.fillStyle = 'rgba(150,58,58,0.85)';
      c.fillRect(dx - 4, dy - 5, dw + 8, 4);
      c.fillStyle = 'rgba(255,255,255,0.18)';
      c.fillRect(dx - 4, dy - 5, dw + 8, 1);
    } else {
      c.fillStyle = '#2a313a';
      c.fillRect(b.x + b.w / 2 - 5, b.y + b.h - 9, 10, 9);
      c.fillStyle = 'rgba(255,255,255,0.10)';
      c.fillRect(b.x + b.w / 2 - 5, b.y + b.h - 9, 10, 1);
    }
  }

  function drawExtra(c, e, rnd) {
    if (e.t === 'grass') {
      c.fillStyle = '#28362a';
      c.fillRect(e.x, e.y, e.w, e.h);
      c.fillStyle = 'rgba(120,170,120,0.07)';
      for (var i = 0; i < 120; i++) c.fillRect(e.x + rnd() * e.w, e.y + rnd() * e.h, 2, 2);
    } else if (e.t === 'tree') {
      c.fillStyle = 'rgba(0,0,0,0.35)';
      c.beginPath(); c.arc(e.x + 3, e.y + 4, e.r, 0, 6.283); c.fill();
      c.fillStyle = '#2c4230';
      c.beginPath(); c.arc(e.x, e.y, e.r, 0, 6.283); c.fill();
      c.fillStyle = '#37533a';
      c.beginPath(); c.arc(e.x - e.r * 0.25, e.y - e.r * 0.3, e.r * 0.62, 0, 6.283); c.fill();
      c.fillStyle = 'rgba(160,200,150,0.10)';
      c.beginPath(); c.arc(e.x - e.r * 0.35, e.y - e.r * 0.4, e.r * 0.3, 0, 6.283); c.fill();
    } else if (e.t === 'path') {
      c.fillStyle = '#3b3830';
      c.fillRect(e.x, e.y, e.w, e.h);
    } else if (e.t === 'bench') {
      c.fillStyle = '#4a3f33';
      c.fillRect(e.x, e.y, 14, 5);
      c.fillStyle = 'rgba(0,0,0,0.3)';
      c.fillRect(e.x, e.y + 5, 14, 2);
    } else if (e.t === 'asphalt') {
      c.fillStyle = '#25282e';
      c.fillRect(e.x, e.y, e.w, e.h);
      c.strokeStyle = 'rgba(0,0,0,0.3)';
      c.strokeRect(e.x + 0.5, e.y + 0.5, e.w - 1, e.h - 1);
    } else if (e.t === 'slot') {
      c.strokeStyle = 'rgba(220,230,240,0.35)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(e.x, e.y + 2); c.lineTo(e.x, e.y + e.h - 2);
      c.moveTo(e.x + e.w, e.y + 2); c.lineTo(e.x + e.w, e.y + e.h - 2);
      c.stroke();
    } else if (e.t === 'dirt') {
      c.fillStyle = '#312b24';
      c.fillRect(e.x, e.y, e.w, e.h);
      c.fillStyle = 'rgba(0,0,0,0.15)';
      for (var d = 0; d < 90; d++) c.fillRect(e.x + rnd() * e.w, e.y + rnd() * e.h, 3, 2);
    } else if (e.t === 'wreck') {
      c.save();
      c.translate(e.x, e.y); c.rotate(e.ang);
      c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(-12, -6, 26, 14);
      c.fillStyle = e.col; c.fillRect(-13, -7, 26, 13);
      c.fillStyle = 'rgba(20,22,26,0.8)'; c.fillRect(-6, -5, 11, 10);
      c.restore();
    } else if (e.t === 'crane') {
      c.fillStyle = '#4b5158'; c.fillRect(e.x, e.y, 8, 8);
      c.strokeStyle = '#5a626b'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(e.x + 4, e.y + 4); c.lineTo(e.x + 34, e.y + 26); c.stroke();
      c.fillStyle = '#3a3f47'; c.fillRect(e.x + 30, e.y + 24, 10, 8);
    } else if (e.t === 'fence') {
      c.strokeStyle = 'rgba(120,130,140,0.35)';
      c.lineWidth = 2;
      c.setLineDash([6, 5]);
      c.strokeRect(e.x + 1, e.y + 1, e.w - 2, e.h - 2);
      c.setLineDash([]);
    } else if (e.t === 'dock') {
      c.fillStyle = '#1d2229';
      c.fillRect(e.x, e.y, e.w, e.h);
      c.fillStyle = 'rgba(255,200,120,0.16)';
      c.fillRect(e.x + 3, e.y + 3, e.w - 6, e.h - 6);
      c.strokeStyle = 'rgba(255,200,120,0.35)';
      c.lineWidth = 1;
      c.strokeRect(e.x + 2.5, e.y + 2.5, e.w - 5, e.h - 5);
    } else if (e.t === 'crate') {
      c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(e.x + 2, e.y + 2, 9, 8);
      c.fillStyle = '#5a4a35'; c.fillRect(e.x, e.y, 9, 8);
    } else if (e.t === 'bay') {
      c.fillStyle = '#2b3a44';
      c.fillRect(e.x, e.y, e.w, e.h);
      c.strokeStyle = 'rgba(120,200,220,0.3)';
      c.lineWidth = 1;
      c.strokeRect(e.x + 0.5, e.y + 0.5, e.w - 1, e.h - 1);
      c.fillStyle = 'rgba(140,210,230,0.12)';
      c.fillRect(e.x + 6, e.y + 6, e.w - 12, e.h - 12);
    } else if (e.t === 'sign') {
      c.fillStyle = '#1e2a33'; c.fillRect(e.x, e.y, e.w, e.h);
      c.fillStyle = 'rgba(120,210,235,0.75)';
      c.font = 'bold 8px monospace';
      c.fillText(e.txt, e.x + 4, e.y + 9);
    } else if (e.t === 'bin') {
      c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(e.x - 2, e.y - 1, 8, 7);
      c.fillStyle = '#3d4a3f'; c.fillRect(e.x - 3, e.y - 2, 7, 6);
      c.fillStyle = '#556356'; c.fillRect(e.x - 3, e.y - 2, 7, 1.5);
    } else if (e.t === 'planter') {
      c.fillStyle = 'rgba(0,0,0,0.32)'; c.fillRect(e.x - 3, e.y - 1, 11, 8);
      c.fillStyle = '#4a3b2c'; c.fillRect(e.x - 4, e.y - 2, 10, 7);
      c.fillStyle = '#35513a'; c.fillRect(e.x - 3, e.y - 4, 8, 4);
      c.fillStyle = '#3f6042'; c.fillRect(e.x - 2, e.y - 5, 5, 3);
    } else if (e.t === 'hydrant') {
      c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(e.x - 1, e.y, 6, 5);
      c.fillStyle = '#9a3a30'; c.fillRect(e.x - 2, e.y - 3, 5, 6);
      c.fillStyle = '#c04a3a'; c.fillRect(e.x - 2, e.y - 3, 5, 1.5);
    } else if (e.t === 'news') {
      c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(e.x - 2, e.y - 2, 10, 9);
      c.fillStyle = '#3b4a5a'; c.fillRect(e.x - 3, e.y - 3, 9, 8);
      c.fillStyle = 'rgba(200,220,240,0.35)'; c.fillRect(e.x - 1, e.y - 1, 5, 4);
    } else if (e.t === 'dumpster') {
      c.fillStyle = 'rgba(0,0,0,0.38)'; c.fillRect(e.x - 4, e.y - 2, 16, 11);
      c.fillStyle = '#2f4a3a'; c.fillRect(e.x - 5, e.y - 4, 14, 10);
      c.fillStyle = '#3d5c47'; c.fillRect(e.x - 5, e.y - 4, 14, 2);
      c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(e.x - 5, e.y + 1, 14, 1);
    } else if (e.t === 'cones') {
      for (var ci = 0; ci < 3; ci++) {
        c.fillStyle = 'rgba(0,0,0,0.3)';
        c.fillRect(e.x + ci * 6, e.y + 1, 5, 4);
        c.fillStyle = '#c4532a';
        c.fillRect(e.x + ci * 6, e.y - 2, 4, 4);
        c.fillStyle = '#e8e2d4';
        c.fillRect(e.x + ci * 6, e.y - 1, 4, 1.2);
      }
    } else if (e.t === 'cratePile') {
      c.fillStyle = 'rgba(0,0,0,0.32)'; c.fillRect(e.x - 1, e.y + 1, 15, 10);
      c.fillStyle = '#5b4a34'; c.fillRect(e.x - 2, e.y - 2, 9, 8);
      c.fillRect(e.x + 6, e.y - 4, 7, 7);
      c.fillStyle = 'rgba(255,255,255,0.10)'; c.fillRect(e.x - 2, e.y - 2, 9, 1);
      c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(e.x - 2, e.y + 2, 9, 1);
    } else if (e.t === 'grate') {
      c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(e.x - 4, e.y - 2, 12, 6);
      c.fillStyle = '#3b414a'; c.fillRect(e.x - 4, e.y - 2, 12, 5);
      c.fillStyle = 'rgba(0,0,0,0.5)';
      for (var gi = 0; gi < 4; gi++) c.fillRect(e.x - 3 + gi * 3, e.y - 1, 1.4, 3);
    } else if (e.t === 'water') {
      c.fillStyle = 'rgba(60,110,130,0.45)';
      c.fillRect(e.x, e.y, e.w, e.h);
    }
  }

  function makeGlow() {
    var s = 128, cv = document.createElement('canvas');
    cv.width = s; cv.height = s;
    var c = cv.getContext('2d');
    var g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,214,150,0.55)');
    g.addColorStop(0.35, 'rgba(255,196,120,0.20)');
    g.addColorStop(1, 'rgba(255,180,90,0)');
    c.fillStyle = g; c.fillRect(0, 0, s, s);
    return cv;
  }

  function renderMinimap(W) {
    var s = 132, cv = document.createElement('canvas');
    cv.width = s; cv.height = s;
    var c = cv.getContext('2d');
    c.fillStyle = '#141a20'; c.fillRect(0, 0, s, s);
    var k = s / MAP_PX;
    c.drawImage(W.mapCanvas, 0, 0, MAP_PX, MAP_PX, 0, 0, s, s);
    c.fillStyle = 'rgba(10,14,18,0.35)'; c.fillRect(0, 0, s, s);
    c.fillStyle = 'rgba(120,160,190,0.55)';
    for (var i = 0; i <= NBLK; i++) {
      var p = G.roadCenter(i) * k;
      c.fillRect(p - 1, 0, 2.4, s);
      c.fillRect(0, p - 1, s, 2.4);
    }
    return cv;
  }

  /* ------------------------------------------------------------------ */
  /* collision                                                           */
  /* ------------------------------------------------------------------ */

  function buildSolidIndex(W) {
    var CELL = 96;
    var cols = Math.ceil(MAP_PX / CELL) + 1;
    var grid = new Array(cols * cols);
    for (var i = 0; i < grid.length; i++) grid[i] = null;
    W.solids.forEach(function (s, idx) {
      var x0 = Math.floor(s.x / CELL), x1 = Math.floor((s.x + s.w) / CELL);
      var y0 = Math.floor(s.y / CELL), y1 = Math.floor((s.y + s.h) / CELL);
      for (var y = y0; y <= y1; y++) {
        for (var x = x0; x <= x1; x++) {
          var k = y * cols + x;
          if (!grid[k]) grid[k] = [];
          grid[k].push(idx);
        }
      }
    });
    W.solidGrid = { CELL: CELL, cols: cols, grid: grid };
  }

  function nearSolids(W, x, y, r) {
    var g = W.solidGrid, out = [], seen = {};
    var x0 = Math.floor((x - r) / g.CELL), x1 = Math.floor((x + r) / g.CELL);
    var y0 = Math.floor((y - r) / g.CELL), y1 = Math.floor((y + r) / g.CELL);
    for (var yy = y0; yy <= y1; yy++) {
      for (var xx = x0; xx <= x1; xx++) {
        if (xx < 0 || yy < 0 || xx >= g.cols || yy >= g.cols) continue;
        var cell = g.grid[yy * g.cols + xx];
        if (!cell) continue;
        for (var i = 0; i < cell.length; i++) {
          var id = cell[i];
          if (seen[id]) continue;
          seen[id] = 1; out.push(W.solids[id]);
        }
      }
    }
    return out;
  }

  G.circleBlocked = function (W, x, y, r) {
    if (x < r || y < r || x > MAP_PX - r || y > MAP_PX - r) return true;
    var list = nearSolids(W, x, y, r);
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      var cx = Math.max(s.x, Math.min(x, s.x + s.w));
      var cy = Math.max(s.y, Math.min(y, s.y + s.h));
      var dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy < r * r) return true;
    }
    return false;
  };

  G.rectBlocked = function (W, x, y, ang, w, h) {
    var c = Math.cos(ang), s = Math.sin(ang);
    var hw = w / 2, hh = h / 2;
    var pts = [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh], [0, 0]];
    for (var i = 0; i < pts.length; i++) {
      var px = x + pts[i][0] * c - pts[i][1] * s;
      var py = y + pts[i][0] * s + pts[i][1] * c;
      if (G.circleBlocked(W, px, py, 2)) return true;
    }
    return false;
  };

})(window.G = window.G || {});
