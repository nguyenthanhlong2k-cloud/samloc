const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT || 4173);
const rooms = new Map();
const root = path.join(__dirname);
const suits = ['♠', '♥', '♦', '♣'];
const ranks = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];

function resultAaTotal(room, playerId) {
  const groups = resultGroups(room);
  const group = groups.find(row => row.winnerId === playerId);
  if (!group) return 0;
  return [...group.opponents.values()].reduce((sum, opponent) => {
    const wonCards = group.games.reduce((total, game) => total + (game.players.find(p => p.id === opponent.id)?.cardsLeft || 0), 0);
    const reverse = groups.find(row => row.winnerId === opponent.id);
    const lostCards = reverse ? reverse.games.reduce((total, game) => total + (game.players.find(p => p.id === playerId)?.cardsLeft || 0), 0) : 0;
    return sum + wonCards - lostCards;
  }, 0);
}
function deck() {
  return suits.flatMap((suit, si) => ranks.map((rank, ri) => ({ id: `${rank}${suit}`, rank, suit, value: ri, suitValue: si })));
}
function sortCards(cards) { return cards.slice().sort((a, b) => a.value - b.value || a.suitValue - b.suitValue); }
function snapshot(room) {
  return {
    code: room.code, status: room.status, maxPlayers: room.maxPlayers,
    players: room.players.map(p => ({ id: p.id, name: p.name, count: p.hand.length, score: resultAaTotal(room, p.id), ready: p.ready, online: p.online,
      dealReady: room.dealVotes.has(p.id), cards: room.status === 'review' ? p.hand : undefined })),
    spectators: room.spectators.map(p => ({ id: p.id, name: p.name, online: p.online })),
    me: null, hand: null, turn: room.players[room.turn]?.id || null,
    current: room.current ? { playerId: room.current.playerId, name: room.players.find(p => p.id === room.current.playerId)?.name, cards: room.current.cards } : null,
    passes: room.passes, message: room.message, winnerId: room.winnerId,
    lastWinnerId: room.lastWinnerId, samDeadline: room.samDeadline,
    samCallerId: room.samCallerId, samVotes: [...room.samVotes],
    turnDeadline: room.turnDeadline, oneLeftId: room.oneLeftId, oneLeftTargetId: room.oneLeftTargetId, reportedOneIds: [...room.reportedOneIds],
    samBroken: room.samBroken, samCaughtId: room.samCaughtId, samCatcherId: room.samCatcherId, dealVotes: [...room.dealVotes],
    reviewDeadline: room.reviewDeadline, results: room.results, dealId: room.dealId,
    trickPlays: room.trickPlays, scoreboard: [...room.scoreboard.values()], scoreEvents: room.scoreEvents,
    revealHands: room.status === 'review'
  };
}
function send(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(data));
}
function jsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = ''; req.on('data', x => raw += x); req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch (e) { reject(e); } });
  });
}
function getRoomPlayer(room, id) {
  return room.players.findIndex(p => p.id === id);
}
function createRoom(name, maxPlayers) {
  let code; do { code = crypto.randomBytes(3).toString('hex').toUpperCase(); } while (rooms.has(code));
  const room = { code, maxPlayers, players: [], status: 'waiting', turn: 0, current: null, passes: 0,
    message: 'Đang chờ người chơi vào bàn.', lastWinnerId: null, winnerId: null,
    creatorId: null, samDeadline: null, samCallerId: null, samVotes: new Set(), spectators: [], reportedOneIds: new Set(),
    turnDeadline: null, oneLeftId: null, oneLeftTargetId: null, samBroken: false,
    dealVotes: new Set(), reviewDeadline: null, results: [], closedAt: null,
    dealId: 0, playSequence: 0, trickPlays: [], playersWhoPlayed: new Set(), samCaughtId: null, samCatcherId: null,
    scoreboard: new Map(), scoreEvents: [], gameScoreEvents: [] };
  rooms.set(code, room); return room;
}
function registerScorePlayer(room, player) {
  if (!room.scoreboard.has(player.id)) room.scoreboard.set(player.id, { id: player.id, name: player.name, points: 0 });
}
function transferPoints(room, receiverId, payerId, points, reason) {
  const receiver = room.scoreboard.get(receiverId), payer = room.scoreboard.get(payerId);
  if (!receiver || !payer) return null;
  receiver.points += points; payer.points -= points;
  const event = { game: room.results.length + 1, reason, receiverId, receiverName: receiver.name, payerId, payerName: payer.name, points };
  room.scoreEvents.push(event); room.gameScoreEvents.push(event); return event;
}
function promoteSpectators(room) {
  if (!room.spectators.length) return;
  const available = Math.max(0, room.maxPlayers - room.players.length);
  const joining = room.spectators.splice(0, available);
  for (const spectator of joining) {
    const player = { id: spectator.id, name: spectator.name, hand: [], ready: false, online: spectator.online };
    room.players.push(player); registerScorePlayer(room, player);
  }
  if (joining.length) {
    room.dealVotes.clear();
    room.message = `${joining.map(p => p.name).join(', ')} đã vào bàn cho ván mới. Mọi người hãy bấm Chia bài.`;
  }
}
function deal(room) {
  room.dealId++; room.trickPlays = []; room.playersWhoPlayed = new Set(); room.reportedOneIds = new Set(); room.gameScoreEvents = [];
  const cards = deck().sort(() => Math.random() - 0.5);
  const handSize = 10;
  room.players.forEach((p, i) => { p.hand = cards.slice(i * handSize, i * handSize + handSize); p.ready = true; });
  room.status = 'sam_window'; room.current = null; room.passes = 0; room.winnerId = null;
  room.turnDeadline = null; room.oneLeftId = null; room.oneLeftTargetId = null; room.samBroken = false;
  room.samCaughtId = null; room.samCatcherId = null;
  room.samDeadline = null; room.samCallerId = null; room.samVotes = new Set();
  room.turn = Math.max(0, room.players.findIndex(p => p.id === (room.lastWinnerId || room.creatorId)));
  const whiteWinner = room.players.find(p => isWhiteWin(p.hand));
  if (whiteWinner) {
    room.samDeadline = null; finishGame(room, getRoomPlayer(room, whiteWinner.id), true, `${whiteWinner.name} tới trắng! Thắng ván và tính như báo Sâm.`); return;
  }
  room.samDeadline = Date.now() + 20_000;
  room.message = 'Có 20 giây để báo Sâm hoặc hủy báo Sâm.';
}
function isWhiteWin(hand) {
  if (hand.length !== 10) return false;
  const counts = new Map(); hand.forEach(c => counts.set(c.value, (counts.get(c.value) || 0) + 1));
  const values = [...counts.keys()].sort((a,b) => a-b);
  const tenStraight = values.length === 10 && !counts.has(12) && values.at(-1) - values[0] === 9;
  const fivePairs = counts.size === 5 && [...counts.values()].every(n => n === 2);
  const oneColor = hand.every(c => '♥♦'.includes(c.suit)) || hand.every(c => '♠♣'.includes(c.suit));
  const fourTwos = counts.get(12) === 4;
  return tenStraight || fivePairs || oneColor || fourTwos;
}
function startPlay(room, leadId) {
  const lead = room.players.findIndex(p => p.id === leadId);
  room.status = 'playing'; room.turn = lead < 0 ? 0 : lead; room.current = null; room.passes = 0;
  room.trickPlays = [];
  room.samDeadline = null; room.turnDeadline = Date.now() + 20_000; room.oneLeftId = null; room.oneLeftTargetId = null;
  room.message = room.samCallerId ? `${room.players[room.turn].name} báo Sâm và đánh đầu.` : `${room.players[room.turn].name} đi đầu ván này.`;
}
function advanceAfterPass(room, pi, timedOut = false) {
  room.passes++; room.message = timedOut ? `${room.players[pi].name} hết giờ, tự bỏ lượt.` : `${room.players[pi].name} bỏ lượt.`;
  if (room.passes >= room.players.length - 1) {
    const leader = getRoomPlayer(room, room.current?.playerId);
    room.turn = leader < 0 ? next(room, pi) : leader; room.current = null; room.passes = 0; room.trickPlays = [];
    room.message = 'Vòng mới. Người giữ lượt trước được đánh.';
  } else room.turn = next(room, pi);
  room.turnDeadline = Date.now() + 20_000;
}
function finishGame(room, pi, samWin = false, messageOverride = null) {
  const winner = room.players[pi];
  if (!winner || ['review', 'closed'].includes(room.status)) return;
  room.status = 'review'; room.winnerId = winner.id; room.lastWinnerId = winner.id;
  room.turnDeadline = null; room.reviewDeadline = Date.now() + 10_000;
  const burnedPlayers = room.players.filter(p => p.id !== winner.id && !room.playersWhoPlayed.has(p.id));
  const game = { number: room.results.length + 1, winnerId: winner.id, winnerName: winner.name,
    samCaughtId: room.samCaughtId, samCatcherId: room.samCatcherId,
    scoreEvents: room.gameScoreEvents.slice(),
    burnedPlayerIds: burnedPlayers.map(p => p.id),
    players: room.players.map(p => ({ id: p.id, name: p.name, cardsLeft: burnedPlayers.some(burned => burned.id === p.id) ? 15 : p.hand.length })) };
  room.results.push(game);
  const ending = messageOverride || (samWin ? `${winner.name} báo Sâm thành công, thắng ván!` : `${winner.name} đã thắng ván! Xem lại bài trong 10 giây.`);
  room.message = burnedPlayers.length ? `${ending} Cháy: ${burnedPlayers.map(p => p.name).join(', ')} — tính đúng 15 lá mỗi người cho ${winner.name}.` : ending;
}
function expireTurn(room) {
  if (room.status === 'review' && room.reviewDeadline && Date.now() >= room.reviewDeadline) {
    room.status = 'finished'; room.reviewDeadline = null; room.message = 'Hết thời gian xem lại. Có thể rời bàn hoặc cùng chia ván mới.';
    promoteSpectators(room);
  }
  if (room.status === 'sam_window' && room.samDeadline && Date.now() >= room.samDeadline) {
    startPlay(room, room.samCallerId || room.lastWinnerId || room.creatorId); return;
  }
  if (room.status !== 'playing' || !room.turnDeadline || Date.now() < room.turnDeadline) return;
  const pi = room.turn, player = room.players[pi];
  if (room.current && room.current.playerId !== player.id) {
    if (room.oneLeftTargetId === player.id) {
      const moves = legalMoves(player.hand, room.current);
      if (moves.length) {
        const singles = moves.filter(m => m.length === 1);
        const candidates = singles.length ? singles : moves;
        const move = sortCards(candidates.reduce((best, m) => Math.max(...m.map(c => c.value)) > Math.max(...best.map(c => c.value)) ? m : best));
        player.hand = player.hand.filter(c => !move.some(m => m.id === c.id));
        room.playersWhoPlayed.add(player.id);
        if (player.hand.length === 1) room.reportedOneIds.add(player.id);
        const caughtCallerId = room.samCallerId && room.samCallerId !== player.id && room.current?.playerId === room.samCallerId ? room.samCallerId : null;
        const caughtCallerName = caughtCallerId ? room.players.find(p => p.id === caughtCallerId)?.name : null;
        const quadCutTwo = !caughtCallerId && room.current?.playerId !== player.id && room.current?.cards.length === 1 && room.current.cards[0].rank === '2' && combo(move)?.type === 'kind4';
        room.oneLeftId = null; room.oneLeftTargetId = null; room.current = { playerId: player.id, cards: move }; room.passes = 0;
        room.trickPlays.push({ id: ++room.playSequence, playerId: player.id, cards: move });
        if (caughtCallerId) {
          room.samCaughtId = caughtCallerId; room.samCatcherId = player.id; room.samBroken = true; room.samCallerId = null;
          const points = room.players.length * 20; transferPoints(room, player.id, caughtCallerId, points, 'Bắt Sâm');
          room.message = `${player.name} BẮT SÂM của ${caughtCallerName}! +${points} điểm; ${caughtCallerName} chịu toàn bộ. Ván kết thúc ngay.`;
          finishGame(room, pi, false, room.message);
        } else {
          if (quadCutTwo) {
            const victimId = room.trickPlays.at(-2)?.playerId;
            transferPoints(room, player.id, victimId, 20, 'Tứ quý chặt 2');
          }
          if (!player.hand.length) finishGame(room, pi, player.id === room.samCallerId);
          else { room.oneLeftId = player.hand.length === 1 ? player.id : null; room.oneLeftTargetId = room.oneLeftId ? room.players[previous(room, pi)].id : null; room.turn = next(room, pi); room.turnDeadline = Date.now() + 20_000; room.message = quadCutTwo ? `${player.name} chặt 2 bằng tứ quý! +20 điểm.` : `${player.name} hết giờ, tự chặn báo 1.`; }
        }
        return;
      }
      room.oneLeftId = null; room.oneLeftTargetId = null;
    }
    advanceAfterPass(room, pi, true); return;
  }
  const card = player.hand.slice().sort((a,b) => a.value - b.value)[0];
  if (!card) return;
  player.hand = player.hand.filter(c => c.id !== card.id); room.playersWhoPlayed.add(player.id); if (player.hand.length === 1) room.reportedOneIds.add(player.id); room.current = { playerId: player.id, cards: [card] }; room.passes = 0;
  room.trickPlays.push({ id: ++room.playSequence, playerId: player.id, cards: [card] });
  const samWin = room.samCallerId === player.id;
  if (player.hand.length === 0) finishGame(room, pi, samWin);
  else { room.oneLeftId = player.hand.length === 1 ? player.id : null; room.oneLeftTargetId = room.oneLeftId ? room.players[previous(room, pi)].id : null; room.turn = next(room, pi); room.turnDeadline = Date.now() + 20_000; room.message = `${player.hand.length === 1 ? `${player.name} báo 1! (đánh tự động do hết giờ)` : `${player.name} hết giờ, tự đánh lá nhỏ nhất.`}`; }
}
function combo(cards) {
  if (!cards.length) return null;
  const counts = new Map(); cards.forEach(c => counts.set(c.value, (counts.get(c.value) || 0) + 1));
  const vals = [...counts.keys()].sort((a, b) => a - b);
  const top = vals.at(-1);
  if (cards.length === 1) return { type: 'single', value: top, size: 1 };
  if (counts.size === 1 && [2, 3, 4].includes(cards.length)) return { type: `kind${cards.length}`, value: top, size: cards.length };
  if (cards.length >= 3 && cards.every(c => c.rank !== '2') && vals.length === cards.length && top - vals[0] === cards.length - 1) return { type: 'straight', value: top, size: cards.length };
  return null;
}
function beats(cards, current, handSize = cards.length) {
  if (!current) return true;
  const a = combo(cards), b = combo(current.cards);
  if (!a || !b) return false;
  if (handSize === 1 && cards.length === 1 && cards[0].rank === '2') return false;
  if (b.type === 'single' && b.value === 12 && a.type === 'kind4') return true;
  if (a.type !== b.type || a.size !== b.size) return false;
  return a.value > b.value;
}
function legalMoves(hand, current) {
  const moves = [];
  for (let mask = 1; mask < (1 << hand.length); mask++) {
    const cards = hand.filter((_, i) => mask & (1 << i));
    if (combo(cards) && beats(cards, current, hand.length)) moves.push(cards);
  }
  return moves;
}
function next(room, i) { return (i + 1) % room.players.length; }
function previous(room, i) { return (i - 1 + room.players.length) % room.players.length; }
function resultGroups(room) {
  const groups = new Map();
  for (const game of room.results) {
    if (!groups.has(game.winnerId)) groups.set(game.winnerId, { winnerId: game.winnerId, winnerName: game.winnerName, games: [], opponents: new Map() });
    const group = groups.get(game.winnerId); group.games.push(game);
    for (const player of game.players.filter(p => p.id !== game.winnerId)) if (!group.opponents.has(player.id)) group.opponents.set(player.id, { id: player.id, name: player.name });
  }
  return [...groups.values()];
}
function exportRows(room) {
  const groups = resultGroups(room), maxWins = Math.max(1, ...groups.map(group => group.games.length));
  const noOpponentColumn = room.results.length > 0 && room.results.every(game => game.players.length === 2) && groups.every(group => group.opponents.size <= 1);
  const headers = ['THẮNG', noOpponentColumn ? '' : 'THUA', ...Array.from({ length: maxWins }, (_, i) => String(i + 1)), 'TỔNG LÁ', 'TỔNG', 'CHÊNH LỆCH', '', 'TỔNG ĐIỂM'];
  const matrix = [headers];
  const totals = new Map(groups.map(group => [group.winnerId, group.opponents.size ? [...group.opponents.values()].reduce((sum, opponent) => {
    const wonCards = group.games.reduce((n, game) => n + (game.players.find(p => p.id === opponent.id)?.cardsLeft || 0), 0);
    const reverse = groups.find(other => other.winnerId === opponent.id);
    const lostCards = reverse ? reverse.games.reduce((n, game) => n + (game.players.find(p => p.id === group.winnerId)?.cardsLeft || 0), 0) : 0;
    return sum + wonCards - lostCards;
  }, 0) : 0]));
  for (const [index, group] of groups.entries()) {
    const opponents = [...group.opponents.values()];
    for (const [rowIndex, opponent] of opponents.entries()) {
      const values = group.games.map(game => game.players.find(p => p.id === opponent.id)?.cardsLeft ?? '');
      while (values.length < maxWins) values.push('');
      const rowTotal = group.games.reduce((n, game) => n + (game.players.find(p => p.id === opponent.id)?.cardsLeft || 0), 0);
      const reverse = groups.find(other => other.winnerId === opponent.id);
      const reverseTotal = reverse ? reverse.games.reduce((n, game) => n + (game.players.find(p => p.id === group.winnerId)?.cardsLeft || 0), 0) : 0;
      const row = [group.winnerName, ...(noOpponentColumn ? [''] : [opponent.name]), ...values, rowTotal, rowIndex === 0 ? 'TỔNG' : '', rowTotal - reverseTotal, '', rowIndex === 0 ? totals.get(group.winnerId) : ''];
      matrix.push(row);
    }
    if (index < groups.length - 1) matrix.push([]);
  }
  const detail = [['Ván', 'Người thắng', 'Người chơi', 'Số lá còn lại']];
  for (const game of room.results) for (const player of game.players) detail.push([game.number, game.winnerName, player.name, player.cardsLeft]);
  return { matrix, detail };
}
function columnName(index) {
  let name = '';
  for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + (n - 1) % 26) + name;
  return name;
}
function xmlEscape(value) {
  return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/[&<>\"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
function worksheetXml(rows) {
  const width = Math.max(1, ...rows.map(r => r.length)), height = Math.max(1, rows.length);
  const data = rows.map((row, ri) => `<row r="${ri + 1}">${row.map((value, ci) => {
    if (value === '' || value === null || value === undefined) return '';
    const cell = `${columnName(ci)}${ri + 1}`;
    if (typeof value === 'number') return `<c r="${cell}"><v>${value}</v></c>`;
    return `<c r="${cell}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
  }).join('')}</row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${columnName(width - 1)}${height}"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="16"/><sheetData>${data}</sheetData></worksheet>`;
}
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(data) { let crc = 0xffffffff; for (const byte of data) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0; }
function zipStore(files) {
  const locals = [], centrals = []; let offset = 0, centralSize = 0;
  const time = 0, date = ((new Date().getFullYear() - 1980) << 9) | ((new Date().getMonth() + 1) << 5) | new Date().getDate();
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8'), data = Buffer.from(file.content, 'utf8'), crc = crc32(data);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8); local.writeUInt16LE(time, 10); local.writeUInt16LE(date, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    locals.push(local, name, data);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(0, 10); central.writeUInt16LE(time, 12); central.writeUInt16LE(date, 14); central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(name.length, 28); central.writeUInt16LE(0, 30); central.writeUInt16LE(0, 32); central.writeUInt16LE(0, 34); central.writeUInt16LE(0, 36); central.writeUInt32LE(0, 38); central.writeUInt32LE(offset, 42);
    centrals.push(central, name); centralSize += central.length + name.length; offset += local.length + name.length + data.length;
  }
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(0, 4); end.writeUInt16LE(0, 6); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16); end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, ...centrals, end]);
}
function workbookBuffer(room) {
  const { matrix, detail } = exportRows(room);
  const scoreRows = [['Người chơi', 'Tổng điểm'], ...[...room.scoreboard.values()].map(player => [player.name, player.points]), [], ['Ván', 'Sự kiện', 'Người được điểm', 'Người chịu điểm', 'Điểm']];
  for (const event of room.scoreEvents) scoreRows.push([event.game, event.reason, event.receiverName, event.payerName, event.points]);
  const files = [
    { name: '[Content_Types].xml', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
    { name: '_rels/.rels', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Bảng kết quả" sheetId="1" r:id="rId1"/><sheet name="Theo từng ván" sheetId="2" r:id="rId2"/><sheet name="Điểm trong bàn" sheetId="3" r:id="rId3"/></sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
    { name: 'xl/styles.xml', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' },
    { name: 'xl/worksheets/sheet1.xml', content: worksheetXml(matrix) },
    { name: 'xl/worksheets/sheet2.xml', content: worksheetXml(detail) },
    { name: 'xl/worksheets/sheet3.xml', content: worksheetXml(scoreRows) }
  ];
  return zipStore(files);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname === '/healthz') return send(res, 200, { ok: true });
    if (url.pathname.startsWith('/api/')) {
      const body = ['POST'].includes(req.method) ? await jsonBody(req) : {};
      let room = rooms.get(String(body.code || url.searchParams.get('code') || '').toUpperCase());
      if (url.pathname === '/api/rooms' && req.method === 'POST') {
        const name = String(body.name || 'Người chơi').trim().slice(0, 20) || 'Người chơi';
        const maxPlayers = Number(body.maxPlayers) === 5 ? 5 : 4;
        room = createRoom(name, maxPlayers);
        const player = { id: crypto.randomUUID(), name, hand: [], ready: false, online: true };
        room.players.push(player); registerScorePlayer(room, player); room.creatorId = player.id; return send(res, 201, { code: room.code, playerId: player.id });
      }
      if (!room) return send(res, 404, { error: 'Không tìm thấy phòng.' });
      if (url.pathname === '/api/join' && req.method === 'POST') {
        const existing = room.players.find(p => p.id === body.playerId);
        if (existing) { existing.online = true; return send(res, 200, { playerId: existing.id, spectator: false }); }
        const existingSpectator = room.spectators.find(p => p.id === body.playerId);
        if (existingSpectator) { existingSpectator.online = true; return send(res, 200, { playerId: existingSpectator.id, spectator: true }); }
        if (room.status === 'closed') return send(res, 409, { error: 'Phòng đã đóng.' });
        const lateJoin = ['sam_window', 'playing', 'review'].includes(room.status);
        if (!lateJoin && room.players.length >= room.maxPlayers) return send(res, 409, { error: 'Phòng đã đủ người.' });
        const name = String(body.name || 'Người chơi').trim().slice(0, 20) || 'Người chơi';
        if (lateJoin) {
          const spectator = { id: crypto.randomUUID(), name, online: true };
          room.spectators.push(spectator);
          room.message = `${name} đã vào xem ván hiện tại; sẽ tham gia ván mới.`;
          return send(res, 201, { playerId: spectator.id, spectator: true });
        }
        if (!['waiting', 'ready', 'finished'].includes(room.status)) return send(res, 409, { error: 'Hiện chưa thể vào phòng này.' });
        const player = { id: crypto.randomUUID(), name, hand: [], ready: false, online: true }; room.players.push(player); registerScorePlayer(room, player);
        return send(res, 201, { playerId: player.id, spectator: false });
      }
      expireTurn(room);
      const playerId = body.playerId || url.searchParams.get('playerId');
      let pi = getRoomPlayer(room, playerId);
      const si = room.spectators.findIndex(p => p.id === playerId);
      if (pi < 0 && si < 0) return send(res, 403, { error: 'Bạn chưa tham gia phòng này.' });
      if (url.pathname === '/api/export' && req.method === 'GET') {
        if (!room.results.length) return send(res, 409, { error: 'Chưa có ván hoàn tất để xuất kết quả.' });
        const bytes = workbookBuffer(room);
        res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="ket-qua-sam-loc-${room.code}.xlsx"`, 'Cache-Control': 'no-store' });
        return res.end(bytes);
      }
      if (url.pathname === '/api/state' && req.method === 'GET') {
        if (pi >= 0) room.players[pi].online = true;
        else room.spectators[si].online = true;
        const s = snapshot(room); s.me = playerId;
        if (pi >= 0) { s.hand = room.players[pi].hand; s.spectator = false; }
        else { s.hand = []; s.spectator = true; }
        return send(res, 200, s);
      }
      if (url.pathname === '/api/leave' && req.method === 'POST' && si >= 0) {
        const [spectator] = room.spectators.splice(si, 1);
        room.message = `${spectator.name} đã rời danh sách chờ.`;
        return send(res, 200, { ok: true });
      }
      const canPromoteForDeal = url.pathname === '/api/start' && req.method === 'POST' && si >= 0 && room.players.length < room.maxPlayers && ['waiting', 'ready', 'finished'].includes(room.status);
      if (pi < 0 && !canPromoteForDeal) return send(res, 403, { error: 'Người xem chỉ có thể xem ván và rời phòng.' });
      if (url.pathname === '/api/start' && req.method === 'POST') {
        if (pi < 0 && si >= 0 && room.players.length < room.maxPlayers && ['waiting', 'ready', 'finished'].includes(room.status)) {
          const [spectator] = room.spectators.splice(si, 1);
          const promoted = { id: spectator.id, name: spectator.name, hand: [], ready: false, online: true };
          room.players.push(promoted); registerScorePlayer(room, promoted); pi = room.players.length - 1;
        }
        if (pi < 0) return send(res, 403, { error: 'Phòng chưa còn ghế trống để chia bài.' });
        if (!['waiting', 'ready', 'finished'].includes(room.status)) return send(res, 409, { error: 'Chưa thể chia bài lúc này.' });
        if (room.players.length < 2) return send(res, 409, { error: 'Cần ít nhất 2 người chơi.' });
        room.dealVotes.add(room.players[pi].id);
        if (room.players.every(p => room.dealVotes.has(p.id))) { room.dealVotes.clear(); deal(room); }
        else { room.status = 'ready'; room.message = `${room.players[pi].name} đã bấm chia bài (${room.dealVotes.size}/${room.players.length}). Chờ cả bàn xác nhận.`; }
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/api/sam' && req.method === 'POST') {
        if (room.status !== 'sam_window') return send(res, 409, { error: 'Thời gian báo Sâm đã kết thúc.' });
        if (Date.now() >= room.samDeadline) { expireTurn(room); return send(res, 409, { error: 'Thời gian báo Sâm đã hết.' }); }
        if (body.action === 'call') {
          if (room.samCallerId && room.samCallerId !== room.players[pi].id) return send(res, 409, { error: 'Đã có người báo Sâm.' });
          room.samCallerId = room.players[pi].id; room.samVotes.clear();
          room.message = `${room.players[pi].name} báo Sâm và được đi đầu ngay.`;
          startPlay(room, room.samCallerId);
        } else if (body.action === 'cancel') {
          if (room.samCallerId === room.players[pi].id) room.samCallerId = null;
          room.samVotes.add(room.players[pi].id);
          room.message = `${room.players[pi].name} hủy báo Sâm.`;
          const allCancel = room.players.every(p => room.samVotes.has(p.id));
          if (allCancel) startPlay(room, room.samCallerId || room.lastWinnerId || room.creatorId);
        } else return send(res, 400, { error: 'Thao tác báo Sâm không hợp lệ.' });
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/api/play' && req.method === 'POST') {
        if (room.status !== 'playing') return send(res, 409, { error: 'Ván chưa bắt đầu.' });
        if (room.turn !== pi) return send(res, 409, { error: 'Chưa đến lượt bạn.' });
        const selected = new Set(body.cards || []); const cards = sortCards(room.players[pi].hand.filter(c => selected.has(c.id)));
        if (cards.length !== selected.size || !combo(cards)) return send(res, 400, { error: 'Bộ bài chưa hợp lệ. Hãy đánh lá lẻ, đôi, sám, tứ quý hoặc sảnh từ 3 lá.' });
        if (!beats(cards, room.current, room.players[pi].hand.length)) return send(res, 400, { error: room.players[pi].hand.length === 1 && cards[0]?.rank === '2' ? 'Còn lá 2 cuối: lá này không chặn được bài đang có.' : 'Bài phải cùng số lá và lớn hơn bộ trước.' });
        if (room.oneLeftTargetId === room.players[pi].id && cards.length === 1) {
          const highest = room.players[pi].hand.reduce((a, c) => c.value > a.value ? c : a, room.players[pi].hand[0]);
          if (cards[0].value !== highest.value) return send(res, 400, { error: 'Có người báo 1: nếu đánh lẻ, bạn phải dùng lá cao nhất.' });
        }
        room.players[pi].hand = room.players[pi].hand.filter(c => !selected.has(c.id));
        room.playersWhoPlayed.add(room.players[pi].id);
        if (room.players[pi].hand.length === 1) room.reportedOneIds.add(room.players[pi].id);
        if (room.oneLeftTargetId === room.players[pi].id) { room.oneLeftId = null; room.oneLeftTargetId = null; }
        const playerId = room.players[pi].id, samWin = room.samCallerId === playerId;
        const previousPlayerId = room.current?.playerId;
        const caughtCallerId = room.samCallerId && room.samCallerId !== playerId && room.current?.playerId === room.samCallerId ? room.samCallerId : null;
        const caughtCallerName = caughtCallerId ? room.players.find(p => p.id === caughtCallerId)?.name : null;
        const quadCutTwo = !caughtCallerId && room.current?.playerId !== playerId && room.current?.cards.length === 1 && room.current.cards[0].rank === '2' && combo(cards)?.type === 'kind4';
        room.current = { playerId, cards }; room.passes = 0;
        room.trickPlays.push({ id: ++room.playSequence, playerId, cards });
        if (caughtCallerId) {
          room.samCaughtId = caughtCallerId; room.samCatcherId = playerId; room.samBroken = true; room.samCallerId = null;
          const points = room.players.length * 20; transferPoints(room, playerId, caughtCallerId, points, 'Bắt Sâm');
          room.message = `${room.players[pi].name} BẮT SÂM của ${caughtCallerName}! +${points} điểm; ${caughtCallerName} chịu toàn bộ. Ván kết thúc ngay.`;
          finishGame(room, pi, false, room.message);
        } else if (quadCutTwo) {
          const points = 20; transferPoints(room, playerId, previousPlayerId, points, 'Tứ quý chặt 2');
          if (room.players[pi].hand.length === 0) finishGame(room, pi, samWin, `${room.players[pi].name} chặt 2 bằng tứ quý, +20 điểm và thắng ván.`);
          else {
            room.oneLeftId = room.players[pi].hand.length === 1 ? playerId : null;
            room.oneLeftTargetId = room.oneLeftId ? room.players[previous(room, pi)].id : null;
            room.message = `${room.players[pi].name} chặt 2 bằng tứ quý! +20 điểm.`;
            room.turn = next(room, pi); room.turnDeadline = Date.now() + 20_000;
          }
        } else if (room.players[pi].hand.length === 0) finishGame(room, pi, samWin);
        else {
          room.oneLeftId = room.players[pi].hand.length === 1 ? playerId : null;
          room.oneLeftTargetId = room.oneLeftId ? room.players[previous(room, pi)].id : null;
          room.message = `${room.players[pi].hand.length === 1 ? `${room.players[pi].name} báo 1!` : `${room.players[pi].name} vừa ra ${cards.length} lá.`}`;
          room.turn = next(room, pi); room.turnDeadline = Date.now() + 20_000;
        }
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/api/pass' && req.method === 'POST') {
        if (room.status !== 'playing' || room.turn !== pi) return send(res, 409, { error: 'Chưa đến lượt bạn.' });
        if (!room.current || room.current.playerId === room.players[pi].id) return send(res, 400, { error: 'Bạn đang giữ lượt, hãy đánh bài.' });
        if (room.oneLeftTargetId === room.players[pi].id && legalMoves(room.players[pi].hand, room.current).length) return send(res, 400, { error: 'Có người báo 1: bạn phải chặn nếu còn bài hợp lệ.' });
        if (room.oneLeftTargetId === room.players[pi].id) { room.oneLeftId = null; room.oneLeftTargetId = null; }
        advanceAfterPass(room, pi);
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/api/leave' && req.method === 'POST') {
        if (!['waiting', 'finished'].includes(room.status)) return send(res, 409, { error: 'Bạn chỉ có thể rời bàn khi chưa chia hoặc sau khi ván kết thúc.' });
        const departing = room.players[pi];
        room.players.splice(pi, 1);
        room.dealVotes.delete(departing.id); room.samVotes.delete(departing.id);
        if (room.samCallerId === departing.id) room.samCallerId = null;
        if (room.oneLeftId === departing.id) { room.oneLeftId = null; room.oneLeftTargetId = null; }
        room.reportedOneIds.delete(departing.id);
        if (room.winnerId === departing.id) room.winnerId = null;
        if (room.lastWinnerId === departing.id || getRoomPlayer(room, room.lastWinnerId) < 0) room.lastWinnerId = null;
        if (room.creatorId === departing.id) room.creatorId = room.players[0]?.id || null;
        room.turn = Math.min(room.turn, Math.max(0, room.players.length - 1));
        room.dealVotes.clear(); room.status = room.players.length < 2 ? 'waiting' : 'finished';
        room.message = room.players.length ? `${departing.name} đã rời bàn. ${room.players.length} người còn lại tiếp tục; các kết quả cũ được giữ nguyên.` : `${departing.name} đã rời bàn. Kết quả ván đã chơi được giữ lại.`;
        promoteSpectators(room);
        return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'Không có đường dẫn này.' });
    }
    const file = url.pathname === '/' ? 'index.html' : path.basename(url.pathname);
    const target = path.join(root, file);
    if (!target.startsWith(root) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) return send(res, 404, { error: 'Not found' });
    const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
    res.writeHead(200, { 'Content-Type': types[path.extname(target)] || 'application/octet-stream' }); fs.createReadStream(target).pipe(res);
  } catch (e) { send(res, 500, { error: 'Máy chủ gặp lỗi.' }); }
});
server.listen(PORT, '0.0.0.0', () => console.log(`Sam Loc is ready at http://localhost:${PORT}`));
