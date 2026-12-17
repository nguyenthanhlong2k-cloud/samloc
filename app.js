const $ = id => document.getElementById(id);
const storage = { name: 'samloc_name', room: 'samloc_room', player: 'samloc_player' };
let current = null, timer = null, selected = new Set(), toastTimer, dealEffectTimer = null, sortEnabled = false, latestHand = [], latestCanAct = false, latestRequired = '', latestState = null, latestDealId = null, autoOpenedRoomCode = null, lastAnimatedDealId = null, lastSeenPlayId = null, lastHandRenderSignature = null, lastOpponentsSignature = null, lastTurnDeadline = null, lastOpponentCounts = new Map();

function toast(text) { const el = $('toast'); el.textContent = text; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2400); }
function identity() { return { name: $('playerName').value.trim().slice(0, 20) || 'Người chơi', code: $('roomCode').value.trim().toUpperCase() }; }
function setBusy(busy) { $('joinBtn').disabled = busy; $('createBtn').disabled = busy; }
async function request(path, payload, method = payload ? 'POST' : 'GET') {
  const response = await fetch(path, { method, headers: payload ? { 'Content-Type': 'application/json' } : {}, body: payload ? JSON.stringify(payload) : undefined });
  const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Không thể kết nối bàn chơi.'); return result;
}
async function joinRoom(create) {
  const { name, code } = identity(); if (!name) { toast('Hãy nhập tên hiển thị.'); $('playerName').focus(); return; }
  setBusy(true);
  try {
    let roomCode = code, playerId;
    if (create) {
      const made = await request('/api/rooms', { name, maxPlayers: Number($('seatCount').value) }); roomCode = made.code; playerId = made.playerId;
    } else {
      if (!roomCode) { toast('Nhập mã phòng, hoặc tạo một bàn mới.'); $('roomCode').focus(); return; }
      const oldCode = localStorage.getItem(storage.room), oldId = localStorage.getItem(storage.player);
      const joined = await request('/api/join', { code: roomCode, name, playerId: oldCode === roomCode ? oldId : null }); playerId = joined.playerId;
    }
    localStorage.setItem(storage.name, name); localStorage.setItem(storage.room, roomCode); localStorage.setItem(storage.player, playerId);
    current = { code: roomCode, playerId }; selected.clear(); lastOpponentsSignature = null; lastTurnDeadline = null; lastAnimatedDealId = null; lastSeenPlayId = null; lastHandRenderSignature = null; $('resultsBtn').classList.remove('hidden'); $('home').classList.add('hidden'); $('room').classList.remove('hidden');
    $('roomCodeDisplay').textContent = roomCode; $('myName').textContent = name; $('connection').textContent = 'Đã kết nối bàn chơi'; $('roomNote').textContent = create ? 'Phòng đã mở. Gửi mã cho bạn bè cùng vào.' : 'Bạn đã vào bàn. Chờ chủ phòng chia bài.';
    lastOpponentCounts.clear(); await refresh(); clearInterval(timer); timer = setInterval(refresh, 1000);
  } catch (e) { toast(e.message); }
  finally { setBusy(false); }
}
function initials(name) { return (name || '?').trim().charAt(0).toUpperCase(); }
function rankSort(a,b) { return a.value - b.value || a.suitValue - b.suitValue; }
function renderHand(hand, canAct, required = '', animateDeal = false, dealId = latestDealId) {
  latestHand = hand || []; latestCanAct = canAct; latestRequired = required;
  latestDealId = dealId;
  const cards = latestHand.slice(); if (sortEnabled) cards.sort(rankSort);
  const signature = JSON.stringify([current?.code, dealId, cards.map(c => c.id), sortEnabled, [...selected].sort()]);
  const area = $('hand');
  if (signature !== lastHandRenderSignature) {
    const oldCards = [...area.querySelectorAll('.playing-card')];
    const oldPositions = new Map(oldCards.map(button => [button.dataset.cardId, button.getBoundingClientRect()]));
    const oldOrder = oldCards.map(button => button.dataset.cardId);
    const newOrder = cards.map(card => card.id);
    const animateReorder = !animateDeal && oldPositions.size > 0 && JSON.stringify(oldOrder) !== JSON.stringify(newOrder);
    area.replaceChildren();
    if (animateDeal) { area.classList.add('dealing'); clearTimeout(dealEffectTimer); dealEffectTimer = setTimeout(() => area.classList.remove('dealing'), 1900); }
    cards.forEach((card, index) => {
      const button = document.createElement('button'); button.className = `playing-card ${'♥♦'.includes(card.suit) ? 'red' : ''} ${selected.has(card.id) ? 'selected' : ''} ${animateDeal ? 'deal-in' : ''}`;
      button.dataset.cardId = card.id; button.style.setProperty('--deal-index', index); button.style.setProperty('--deal-offset', `${(index - (cards.length - 1) / 2) * 17}px`);
      button.type = 'button'; button.disabled = !canAct; button.setAttribute('aria-label', `${card.rank} ${card.suit}`);
      const rank = document.createElement('span'); rank.textContent = card.rank; const suit = document.createElement('small'); suit.textContent = card.suit; button.append(rank, suit);
      button.addEventListener('click', () => { if (selected.has(card.id)) selected.delete(card.id); else selected.add(card.id); renderHand(latestHand, latestCanAct, latestRequired); }); area.append(button);
    });
    if (animateReorder) {
      const moved = [...area.querySelectorAll('.playing-card')].filter(button => oldPositions.has(button.dataset.cardId));
      for (const button of moved) {
        const before = oldPositions.get(button.dataset.cardId), after = button.getBoundingClientRect();
        const dx = before.left - after.left, dy = before.top - after.top;
        button.style.transition = 'none'; button.style.transform = `translate(${dx}px,${dy}px)`; button.getBoundingClientRect();
      }
      requestAnimationFrame(() => moved.forEach(button => { button.style.transition = 'transform 420ms cubic-bezier(.2,.75,.25,1)'; button.style.transform = ''; setTimeout(() => { button.style.transition = ''; }, 460); }));
    }
    lastHandRenderSignature = signature;
  }
  area.querySelectorAll('.playing-card').forEach(button => { button.disabled = !canAct; });
  $('playBtn').disabled = !canAct || selected.size === 0;
  $('handInstruction').textContent = required || (canAct ? (selected.size ? `${selected.size} lá đang chọn` : 'Chọn lá bài muốn đánh') : 'Chờ đến lượt của bạn');
}
function secondsLeft(deadline) { return deadline ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : 0; }
function attachTurnTimer(avatar, deadline) {
  avatar.querySelector('.turn-timer')?.remove();
  if (!deadline) return;
  const elapsed = Math.max(0, Math.min(20, 20 - (deadline - Date.now()) / 1000));
  if (elapsed >= 20) return;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('aria-hidden', 'true'); svg.classList.add('turn-timer');
  const track = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  track.setAttribute('cx', '50'); track.setAttribute('cy', '50'); track.setAttribute('r', '45'); track.classList.add('timer-track');
  const arc = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  arc.setAttribute('cx', '50'); arc.setAttribute('cy', '50'); arc.setAttribute('r', '45'); arc.classList.add('timer-arc');
  svg.style.animationDelay = `-${elapsed}s`;
  arc.style.animationDelay = `-${elapsed}s`;
  svg.append(track, arc); avatar.append(svg);
  if (typeof arc.animate === 'function') arc.animate(
    [{ strokeDashoffset: 0 }, { strokeDashoffset: 283 }],
    { duration: 20_000, delay: -elapsed * 1000, easing: 'linear', fill: 'forwards' }
  );
}
function render(state) {
  latestState = state;
  const spectator = state.spectator === true;
  const me = state.players.find(p => p.id === state.me) || (state.spectators || []).find(p => p.id === state.me); if (!me) return;
  const isMe = !spectator && state.turn === state.me, samWindow = state.status === 'sam_window';
  const review = state.status === 'review', closed = state.status === 'closed';
  $('tableFelt').dataset.phase = state.status;
  $('tableFelt').dataset.dealt = ['sam_window', 'playing', 'review'].includes(state.status) ? 'true' : 'false';
  $('tableFelt').dataset.seatCount = String(state.maxPlayers || 4);
  $('tableFelt').classList.toggle('spectator-view', spectator);
  const spectators = state.spectators || [];
  $('playerCount').textContent = spectators.length ? `${state.players.length}/${state.maxPlayers} chơi · ${spectators.length} chờ` : `${state.players.length}/${state.maxPlayers} người`;
  $('myName').textContent = me.name;
  $('handCount').textContent = spectator ? 'ĐANG CHỜ' : `${me.count} lá`;
  $('myScore').textContent = `${(me.score || 0) > 0 ? '+' : ''}${me.score || 0} điểm`;
  $('myAvatar').classList.toggle('is-one-left', (state.reportedOneIds || [state.oneLeftId]).includes(state.me));
  $('myAvatar').classList.toggle('is-spectator', spectator);
  $('myAvatar').classList.toggle('is-winner', state.winnerId === state.me);
  $('myAvatar').classList.toggle('is-sam-catcher', state.samCatcherId === state.me);
  $('myAvatar').classList.toggle('is-sam-caught', state.samCaughtId === state.me);
  const myTurnActive = !spectator && state.status === 'playing' && isMe;
  if (myTurnActive && lastTurnDeadline !== state.turnDeadline) attachTurnTimer($('myAvatar'), state.turnDeadline);
  if (!myTurnActive) $('myAvatar').querySelector('.turn-timer')?.remove();
  $('myAvatar').classList.toggle('is-turning', myTurnActive);
  lastTurnDeadline = myTurnActive ? state.turnDeadline : null;
  $('myTurn').textContent = spectator ? 'Chờ ván mới' : state.status === 'playing' ? (isMe ? '' : 'Đang chờ') : review ? 'Xem lại bài' : closed ? 'Phòng đã chốt' : state.status === 'finished' ? 'Ván đã kết thúc' : samWindow ? 'Chọn báo Sâm hoặc hủy' : state.dealVotes.includes(state.me) ? 'Đã xác nhận chia bài' : 'Chờ chia bài';
  $('myTurn').classList.toggle('hidden', !spectator && state.status === 'playing' && isMe);
  const caller = state.players.find(p => p.id === state.samCallerId);
  if (closed) $('turnMessage').textContent = 'Phòng đã chốt kết quả';
  else if (review) $('turnMessage').textContent = state.message?.includes('tới trắng') ? `${state.message} · xem lại ${secondsLeft(state.reviewDeadline)} giây` : `Xem lại bài còn ${secondsLeft(state.reviewDeadline)} giây`;
  else if (state.status === 'finished') $('turnMessage').textContent = 'Ván đã kết thúc';
  else if (samWindow) $('turnMessage').textContent = caller ? `${caller.name} đã báo Sâm · ${secondsLeft(state.samDeadline)}s` : `Thời gian báo Sâm · ${secondsLeft(state.samDeadline)}s`;
  else if (state.status === 'ready') $('turnMessage').textContent = `Chờ chia bài · ${state.dealVotes.length}/${state.players.length} đã xác nhận`;
  else if (isMe) $('turnMessage').textContent = `${state.oneLeftTargetId === state.me ? 'Chặn người báo 1 · ' : ''}Đến lượt bạn`;
  else $('turnMessage').textContent = `${state.players.find(p => p.id === state.turn)?.name || 'Đang chờ'} đang đánh`;
  $('tableHint').textContent = spectator ? 'Bạn đang xem trực tiếp. Sau ván này, bạn sẽ được tham gia ván mới.' : review ? 'Bài còn trên tay của cả bàn đang được lật ngửa.' : state.oneLeftId ? `${state.players.find(p => p.id === state.oneLeftId)?.name || 'Một người chơi'} báo 1 — người ngồi trước họ phải chặn.` : state.current ? 'Chọn bộ bài cùng loại và cùng số lá để chặn.' : 'Đánh lá lẻ, đôi, sám, tứ quý hoặc sảnh.';
  $('roomNote').textContent = state.message || 'Mời bạn bè vào bàn bằng mã phòng.';
  const activeOthers = state.players.filter(p => p.id !== state.me);
  const waitingOthers = spectators.filter(p => p.id !== state.me).map(p => ({ ...p, spectatorSeat: true, count: 0, score: 0 }));
  const others = [...activeOthers, ...waitingOthers]; const opponents = $('opponents');
  const opponentSignature = JSON.stringify([state.status, state.turn, state.turnDeadline, state.oneLeftId, state.oneLeftTargetId, state.reportedOneIds, state.winnerId, state.samCallerId, state.samCaughtId, state.samCatcherId, state.dealVotes, others.map(p => [p.id,p.name,p.count,p.score,p.online,p.dealReady,p.cards,p.spectatorSeat])]);
  if (opponentSignature !== lastOpponentsSignature) {
    opponents.replaceChildren();
    // Five-seat rooms use a balanced oval around the felt; the local player takes the bottom seat.
    const seats = state.maxPlayers === 5
      ? (spectator ? ['five-left','five-upper-left','five-top','five-upper-right','five-right'] : others.length === 1 ? ['five-upper-right'] : others.length === 2 ? ['five-upper-left','five-upper-right'] : others.length === 3 ? ['five-left','five-top','five-right'] : ['five-left','five-upper-left','five-upper-right','five-right'])
      : (others.length === 1 ? ['seat-top-right'] : others.length === 2 ? ['seat-top-left','seat-top-right'] : others.length === 3 ? ['seat-top-left','seat-top-right','seat-right'] : ['seat-top-left','seat-top-right','seat-left','seat-right']);
    others.forEach((p, seatIndex) => {
    const node = document.createElement('div'); node.dataset.playerId = p.id; node.className = `opponent ${seats[seatIndex] || 'seat-right'} ${p.spectatorSeat ? 'spectator-seat' : ''} ${state.turn === p.id ? 'active' : ''} ${state.winnerId === p.id ? 'is-winner' : ''}`;
    const avatar = document.createElement('div'); avatar.className = `avatar ${((state.reportedOneIds || [state.oneLeftId]).includes(p.id)) ? 'is-one-left' : ''} ${p.spectatorSeat ? 'is-spectator' : ''} ${state.winnerId === p.id ? 'is-winner' : ''} ${state.samCatcherId === p.id ? 'is-sam-catcher' : ''} ${state.samCaughtId === p.id ? 'is-sam-caught' : ''} ${state.status === 'playing' && state.turn === p.id ? 'is-turning' : ''}`; avatar.textContent = initials(p.name);
    if (!p.spectatorSeat && state.status === 'playing' && state.turn === p.id) attachTurnTimer(avatar, state.turnDeadline);
    const info = document.createElement('div'); info.className = 'player-info';
    const name = document.createElement('div'); name.className = 'player-name'; name.textContent = p.name;
    const count = document.createElement('div'); count.className = 'cards-back';
    count.textContent = p.spectatorSeat ? 'Chờ ván mới' : samWindow ? `${p.count} lá${state.samCallerId === p.id ? ' · Báo Sâm' : ''}` : state.status === 'playing' ? `${p.count} lá` : review ? `${p.count} lá còn` : state.status === 'ready' ? (p.dealReady ? '✓ Đã bấm chia bài' : 'Chờ xác nhận') : '● Đang chờ';
    const score = document.createElement('div'); score.className = 'player-score'; score.textContent = `${(p.score || 0) > 0 ? '+' : ''}${p.score || 0} điểm`;
    info.append(name, count, score);
    node.append(avatar, info);
    if (!p.spectatorSeat && (samWindow || state.status === 'playing')) {
      const previousCount = lastOpponentCounts.get(p.id);
      const backs = document.createElement('div'); backs.className = 'opponent-hand'; backs.setAttribute('aria-label', `${p.count} lá bài úp`);
      backs.style.setProperty('--back-count', p.count);
      for (let cardIndex = 0; cardIndex < p.count; cardIndex++) {
        const back = document.createElement('span'); back.className = 'opponent-card-back'; back.style.setProperty('--back-index', cardIndex); backs.append(back);
      }
      if (Number.isInteger(previousCount) && previousCount > p.count) {
        for (let removed = 0; removed < Math.min(previousCount - p.count, 5); removed++) {
          const leaving = document.createElement('span'); leaving.className = 'opponent-card-back card-leaving'; leaving.style.setProperty('--back-index', p.count + removed); backs.append(leaving);
          setTimeout(() => leaving.remove(), 420);
        }
      }
      lastOpponentCounts.set(p.id, p.count); node.append(backs);
    }
    if (review && !p.spectatorSeat) {
      const reveal = document.createElement('div'); reveal.className = 'review-cards';
      if (p.cards?.length) for (const card of p.cards) { const mini = document.createElement('span'); mini.className = `mini-card ${'♥♦'.includes(card.suit) ? 'red' : ''}`; mini.textContent = `${card.rank}${card.suit}`; reveal.append(mini); }
      else { const empty = document.createElement('span'); empty.className = 'cards-empty'; empty.textContent = 'Hết bài'; reveal.append(empty); }
      node.append(reveal);
    }
    opponents.append(node);
    });
    lastOpponentsSignature = opponentSignature;
  }
  const played = $('playedCards'); played.replaceChildren();
  const plays = state.trickPlays || [];
  if (!plays.length) lastSeenPlayId = null;
  const newestPlayId = plays.length ? Math.max(...plays.map(p => p.id)) : 0;
  for (const [index, move] of plays.entries()) {
    const group = document.createElement('div'); group.className = `played-group ${move.id === newestPlayId && move.id > (lastSeenPlayId || 0) ? 'play-in' : ''}`; group.style.setProperty('--play-index', index); group.style.setProperty('--play-x', `${Math.min(index, 12) * 4}px`); group.style.setProperty('--play-y', `${Math.min(index, 12) * -3}px`);
    if (group.classList.contains('play-in')) {
      const source = move.playerId === state.me ? $('hand') : opponents.querySelector(`.opponent[data-player-id="${move.playerId}"] .avatar`);
      const sourceRect = source?.getBoundingClientRect(), targetRect = played.getBoundingClientRect();
      const fromX = sourceRect ? sourceRect.left + sourceRect.width / 2 - (targetRect.left + targetRect.width / 2) : 0;
      const fromY = sourceRect ? sourceRect.top + sourceRect.height / 2 - (targetRect.top + targetRect.height / 2) : 0;
      group.style.setProperty('--throw-x', `${fromX}px`); group.style.setProperty('--throw-y', `${fromY}px`);
    }
    if (move.cards.length >= 7) group.classList.add('many-cards');
    group.title = state.players.find(p => p.id === move.playerId)?.name || '';
    for (const card of move.cards.slice().sort(rankSort)) { const node = document.createElement('div'); node.className = `played-card ${'♥♦'.includes(card.suit) ? 'red' : ''}`; const rank = document.createElement('span'); rank.textContent = card.rank; const suit = document.createElement('small'); suit.textContent = card.suit; node.append(rank,suit); group.append(node); }
    played.append(group);
  }
  if (plays.length) lastSeenPlayId = Math.max(...plays.map(p => p.id));
  const canVoteDeal = ['waiting', 'ready', 'finished'].includes(state.status);
  const spectatorCanJoinDeal = spectator && canVoteDeal && state.players.length < state.maxPlayers;
  $('startBtn').classList.toggle('hidden', !canVoteDeal || closed || (spectator && !spectatorCanJoinDeal));
  const didVote = state.dealVotes.includes(state.me);
  $('startBtn').textContent = spectatorCanJoinDeal ? `Vào bàn · Chia bài (${state.dealVotes.length}/${state.players.length})` : didVote ? `Đã xác nhận (${state.dealVotes.length}/${state.players.length})` : `Chia bài (${state.dealVotes.length}/${state.players.length})`;
  $('startBtn').disabled = state.players.length < 1 || (!spectatorCanJoinDeal && didVote);
  $('startBtn').setAttribute('aria-label', spectatorCanJoinDeal ? 'Vào bàn và xác nhận chia bài' : didVote ? `Đã xác nhận chia bài, ${state.dealVotes.length} trên ${state.players.length}` : `Chia bài, ${state.dealVotes.length} trên ${state.players.length} người đã xác nhận`);
  $('passBtn').classList.toggle('hidden', state.status !== 'playing' || !isMe || !state.current || state.current.playerId === state.me);
  $('samBtn').classList.toggle('hidden', !samWindow || !!state.samCallerId || spectator);
  $('cancelSamBtn').classList.toggle('hidden', !samWindow || spectator);
  $('cancelSamBtn').textContent = `Hủy báo Sâm (${state.samVotes.length}/${state.players.length})`;
  const mayPlay = state.status === 'playing' && isMe;
  $('playBtn').classList.toggle('hidden', !mayPlay);
  $('sortBtn').classList.toggle('hidden', spectator || !['sam_window', 'playing'].includes(state.status));
  $('lobbyTip').classList.toggle('hidden', !spectator && !['waiting', 'ready', 'sam_window', 'finished', 'review'].includes(state.status));
  $('lobbyTip').textContent = spectator ? 'Bạn đang xem ván hiện tại. Hết ván, bạn sẽ được thêm vào bàn và có thể bấm Chia bài.' : samWindow ? 'Có 20 giây để báo Sâm hoặc hủy. Khi mọi người hủy, ván bắt đầu ngay.' : review ? 'Bài sẽ úp lại sau 10 giây. Chỉ có thể rời bàn khi thời gian xem lại kết thúc.' : canVoteDeal ? 'Mỗi người chơi cần bấm “Chia bài”; đủ xác nhận thì ván mới bắt đầu.' : 'Chờ người chơi.';
  const required = state.oneLeftTargetId === state.me ? 'Có người báo 1 · đánh lá đơn cao nhất hoặc chặn bằng bộ hợp lệ' : '';
  const animateDeal = ['sam_window', 'review'].includes(state.status) && state.dealId > 0 && state.dealId !== lastAnimatedDealId;
  if (animateDeal) lastAnimatedDealId = state.dealId;
  renderHand(state.hand, mayPlay, required, animateDeal, state.dealId);
  $('leaveBtn').disabled = !spectator && !['waiting', 'finished'].includes(state.status);
  $('leaveBtn').classList.toggle('hidden', !spectator && !['waiting', 'finished'].includes(state.status));
  $('leaveBtn').title = 'Rời bàn; người chơi còn lại tiếp tục.';
  $('leaveBtn').textContent = closed ? 'Bàn đã chốt' : 'Rời bàn';
  $('tableActions').classList.toggle('finale', state.status === 'finished' || closed);
  $('roomPhaseLabel').textContent = closed ? '♠ Đã chốt' : state.status === 'review' ? '♠ Xem lại' : state.status === 'playing' ? '♠ Đang chơi' : samWindow ? '♠ Báo Sâm' : '♠ Chờ';
  $('downloadResults').disabled = !state.results?.length;
  $('downloadResults').title = state.results?.length ? 'Tải bảng kết quả dạng Excel' : 'Cần có ít nhất một ván hoàn tất';
  $('newRoomBtn').classList.toggle('hidden', !closed);
  if (closed && autoOpenedRoomCode !== current?.code) { autoOpenedRoomCode = current.code; setResultsOpen(true); }
  if ($('resultsPanel').classList.contains('hidden') === false) renderResults(state.results || []);
}
function resultGroups(results) {
  const groups = new Map();
  for (const game of results || []) {
    if (!groups.has(game.winnerId)) groups.set(game.winnerId, { winnerId: game.winnerId, winnerName: game.winnerName, games: [], opponents: new Map() });
    const group = groups.get(game.winnerId); group.games.push(game);
    for (const p of game.players.filter(x => x.id !== game.winnerId)) if (!group.opponents.has(p.id)) group.opponents.set(p.id, { id: p.id, name: p.name });
  }
  return [...groups.values()];
}
function renderScoreSummary(state = latestState) {
  const panel = $('scoreSummary'); panel.replaceChildren();
  const players = state?.scoreboard || [];
  if (!players.length) return;
  const title = document.createElement('h3'); title.textContent = 'ĐIỂM TRONG PHÒNG'; panel.append(title);
  const table = document.createElement('table'); table.className = 'score-table';
  const head = document.createElement('thead'), headRow = document.createElement('tr');
  for (const label of ['Người chơi', 'Điểm hiện tại']) { const cell = document.createElement('th'); cell.textContent = label; headRow.append(cell); }
  head.append(headRow); table.append(head);
  const body = document.createElement('tbody');
  for (const player of players) { const row = document.createElement('tr'); const name = document.createElement('td'); name.textContent = player.name; const points = document.createElement('td'); points.textContent = `${player.points > 0 ? '+' : ''}${player.points} điểm`; row.append(name, points); body.append(row); }
  table.append(body); panel.append(table);
  const events = state?.scoreEvents || [];
  if (events.length) {
    const ledgerTitle = document.createElement('h4'); ledgerTitle.textContent = 'Các lần bắt'; panel.append(ledgerTitle);
    const list = document.createElement('ul'); list.className = 'score-events';
    for (const event of [...events].reverse()) { const item = document.createElement('li'); item.textContent = `Ván ${event.game}: ${event.receiverName} +${event.points} (${event.reason}); ${event.payerName} chịu -${event.points}.`; list.append(item); }
    panel.append(list);
  }
}
function renderResults(results = []) {
  const content = $('resultsContent'); content.replaceChildren();
  renderScoreSummary(latestState);
  if (!results.length) { const empty = document.createElement('p'); empty.className = 'empty-results'; empty.textContent = 'Chưa có ván hoàn tất trong phòng này.'; content.append(empty); return; }
  const groups = resultGroups(results), maxWins = Math.max(1, ...groups.map(group => group.games.length));
  const noOpponentColumn = results.every(game => game.players.length === 2) && groups.every(group => group.opponents.size <= 1);
  const columns = ['THẮNG', noOpponentColumn ? '' : 'THUA', ...Array.from({ length: maxWins }, (_, i) => String(i + 1)), 'TỔNG', 'TỔNG', 'Y', 'Z', 'AA'];
  const scroll = document.createElement('div'); scroll.className = 'result-table-scroll';
  const table = document.createElement('table'); table.className = 'result-table result-sheet';
  const thead = document.createElement('thead'), header = document.createElement('tr');
  const corner = document.createElement('th'); corner.className = 'row-corner'; header.append(corner);
  for (const column of columns) { const cell = document.createElement('th'); cell.textContent = column; header.append(cell); }
  thead.append(header); table.append(thead);
  const tbody = document.createElement('tbody'); let rowNumber = 1;
  groups.forEach((group, groupIndex) => {
    const opponents = [...group.opponents.values()], rows = noOpponentColumn ? [opponents[0] || null] : opponents;
    const stats = new Map(opponents.map(opponent => {
      const total = group.games.reduce((sum, game) => sum + (game.players.find(p => p.id === opponent.id)?.cardsLeft || 0), 0);
      const reverse = groups.find(other => other.winnerId === opponent.id);
      const reverseTotal = reverse ? reverse.games.reduce((sum, game) => sum + (game.players.find(p => p.id === group.winnerId)?.cardsLeft || 0), 0) : 0;
      return [opponent.id, { total, difference: total - reverseTotal }];
    }));
    const groupTotal = [...stats.values()].reduce((sum, row) => sum + row.difference, 0);
    rows.forEach((opponent, rowIndex) => {
      const row = document.createElement('tr');
      const gutter = document.createElement('th'); gutter.className = 'row-number'; gutter.textContent = String(rowNumber++); row.append(gutter);
      const winner = document.createElement('td'); winner.textContent = rowIndex === 0 ? group.winnerName : ''; row.append(winner);
      const other = document.createElement('td'); other.textContent = noOpponentColumn ? '' : opponent?.name || ''; row.append(other);
      for (let i = 0; i < maxWins; i++) {
        const cell = document.createElement('td'), game = group.games[i];
        if (game && opponent) cell.textContent = game.players.find(p => p.id === opponent.id)?.cardsLeft ?? '';
        row.append(cell);
      }
      const stat = opponent ? stats.get(opponent.id) : { total: 0, difference: 0 };
      for (const value of [stat.total, rowIndex === 0 ? 'TỔNG' : '', stat.difference, '', rowIndex === 0 ? groupTotal : '']) { const cell = document.createElement('td'); cell.textContent = String(value ?? ''); row.append(cell); }
      tbody.append(row);
    });
    if (groupIndex < groups.length - 1) { const spacer = document.createElement('tr'); spacer.className = 'result-spacer'; const cell = document.createElement('td'); cell.colSpan = columns.length + 1; spacer.append(cell); tbody.append(spacer); rowNumber++; }
  });
  table.append(tbody); scroll.append(table); content.append(scroll);
}
function setResultsOpen(open) {
  $('resultsPanel').classList.toggle('hidden', !open); $('resultsBackdrop').classList.toggle('hidden', !open);
  $('resultsBtn').setAttribute('aria-expanded', String(open));
  if (open) renderResults(latestState?.results || []);
}
async function refresh() { if (!current) return; try { const state = await request(`/api/state?code=${encodeURIComponent(current.code)}&playerId=${encodeURIComponent(current.playerId)}`); render(state); } catch { $('connection').textContent = 'Mất kết nối, đang thử lại…'; } }
async function act(path, body = {}) { if (!current) return; try { await request(path, { ...body, code: current.code, playerId: current.playerId }); if (path === '/api/play') sortEnabled = true; selected.clear(); await refresh(); } catch(e) { toast(e.message); await refresh(); } }
$('createBtn').addEventListener('click', () => joinRoom(true)); $('joinBtn').addEventListener('click', () => joinRoom(false));
$('roomCode').addEventListener('input', e => e.target.value = e.target.value.replace(/[^a-z0-9]/gi,'').toUpperCase());
$('playerName').value = localStorage.getItem(storage.name) || '';
$('startBtn').addEventListener('click', () => act('/api/start'));
$('samBtn').addEventListener('click', () => act('/api/sam', { action: 'call' }));
$('cancelSamBtn').addEventListener('click', () => act('/api/sam', { action: 'cancel' }));
$('playBtn').addEventListener('click', () => act('/api/play', { cards: [...selected] }));
$('passBtn').addEventListener('click', () => act('/api/pass'));
$('sortBtn').addEventListener('click', () => { sortEnabled = true; renderHand(latestHand, latestCanAct, latestRequired); });
$('resultsBtn').addEventListener('click', () => setResultsOpen($('resultsPanel').classList.contains('hidden')));
$('closeResults').addEventListener('click', () => setResultsOpen(false));
$('resultsBackdrop').addEventListener('click', () => setResultsOpen(false));
$('downloadResults').addEventListener('click', () => {
  if (!current) return;
  window.location.href = `/api/export?code=${encodeURIComponent(current.code)}&playerId=${encodeURIComponent(current.playerId)}`;
});
$('newRoomBtn').addEventListener('click', () => {
  current = null; latestState = null; clearInterval(timer); setResultsOpen(false);
  $('room').classList.add('hidden'); $('home').classList.remove('hidden'); $('connection').textContent = 'Sẵn sàng vào bàn';
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') setResultsOpen(false); });
$('copyBtn').addEventListener('click', async () => { try { await navigator.clipboard.writeText(current?.code || ''); toast('Đã sao chép mã phòng.'); } catch { toast(`Mã phòng: ${current?.code || ''}`); } });
$('leaveBtn').addEventListener('click', async () => {
  if (!current || $('leaveBtn').disabled) return;
  try {
    await request('/api/leave', { code: current.code, playerId: current.playerId });
    current = null; latestState = null; selected.clear(); clearInterval(timer); timer = null;
    localStorage.removeItem(storage.room); localStorage.removeItem(storage.player); $('roomCode').value = '';
    setResultsOpen(false); $('resultsBtn').classList.add('hidden'); $('room').classList.add('hidden'); $('home').classList.remove('hidden');
    $('connection').textContent = 'Bạn đã rời bàn. Những người còn lại vẫn có thể tiếp tục chơi.';
    lastOpponentsSignature = null; lastHandRenderSignature = null;
  }
  catch(e) { toast(e.message); await refresh(); }
});
$('rulesBtn').addEventListener('click', () => $('rulesDialog').showModal()); $('closeRules').addEventListener('click', () => $('rulesDialog').close());
if (localStorage.getItem(storage.room) && localStorage.getItem(storage.player)) $('roomCode').value = localStorage.getItem(storage.room);
