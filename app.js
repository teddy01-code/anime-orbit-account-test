import { initOrbitAccounts } from './accounts.js?v=signup-fix-1';

const watchLinks = window.orbitWatchLinks || {};
const titles = window.orbitTitles || [];
let genre = 'All', view = 'explore', accountState = null, authBusy = false;
const search = document.getElementById('search');
const grid = document.getElementById('grid');
const dialog = document.getElementById('details');
const accounts = await initOrbitAccounts();
const escapeHTML = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const justwatch = query => 'https://www.justwatch.com/za/search?q=' + encodeURIComponent(query);

function showDetails(item) {
  if (!item) return;
  document.getElementById('detailTitle').textContent = item.name;
  document.getElementById('detailText').textContent = item.genre + (item.type === 'movie' ? ' · Movie' : '') + ' · ' + item.summary;
  const match = watchLinks[item.id];
  const watch = document.getElementById('watch');
  watch.href = match ? match.url : justwatch(item.name);
  watch.textContent = match && match.direct ? 'View on JustWatch SA ↗' : 'Search JustWatch SA ↗';
  document.getElementById('crunchy').href = 'https://www.crunchyroll.com/search?q=' + encodeURIComponent(item.name);
  dialog.showModal();
}

function renderAccount() {
  if (!accountState) return;
  const user = accountState.user;
  const form = document.getElementById('accountForm');
  const signedIn = document.getElementById('signedInActions');
  form.hidden = !!user;
  signedIn.hidden = !user;
  const signedInAs = document.getElementById('signedInAs');
  signedInAs.hidden = !user;
  signedInAs.textContent = user ? 'Signed in as ' + user.email : '';
  const status = document.getElementById('accountStatus');
  status.textContent = accountState.message || (user ? 'Your saved list belongs to this account.' : 'No account signed in.');
  status.classList.toggle('error', !!accountState.error);
  document.getElementById('resendVerification').hidden = !user || accountState.verified;
  document.getElementById('refreshVerification').hidden = !user || accountState.verified;
  document.getElementById('retrySync').hidden = !user || !accountState.error || !accountState.configReady;
  const actionDisabled = authBusy || !accountState.configReady;
  ['signIn', 'signUp', 'resetPassword'].forEach(id => { document.getElementById(id).disabled = actionDisabled; });
  ['signOut', 'resendVerification', 'refreshVerification', 'retrySync'].forEach(id => { document.getElementById(id).disabled = authBusy || accountState.loading; });
  const saveDisabled = accountState.loading || accountState.pending || (!!user && !accountState.verified);
  grid.querySelectorAll('[data-save]').forEach(button => { button.disabled = saveDisabled; });
  const helper = document.getElementById('listHelper');
  helper.textContent = user
    ? (accountState.verified ? 'My list is linked to this account and syncs across devices.' : 'Verify your email to use the cloud list. Your guest list remains separate on this device.')
    : 'Guest saves stay in this browser on this device; sign in to use a separate cloud list.';
}

function render() {
  if (!accountState) return;
  document.body.classList.toggle('list-view', view === 'list');
  const saved = accountState.saved;
  const query = search.value.trim().toLowerCase();
  let found = titles.filter(item => (view === 'explore' || saved.includes(item.id)) &&
    (genre === 'All' || (genre === 'Movies' ? item.type === 'movie' : item.genre === genre)) &&
    (item.name + ' ' + item.genre).toLowerCase().includes(query));
  if (document.getElementById('sortOrder').value === 'az') found.sort((a, b) => a.name.localeCompare(b.name));
  document.getElementById('filters').innerHTML = ['All', 'Movies', 'Action', 'Adventure', 'Comedy', 'Fantasy', 'Romance', 'Sports', 'Thriller']
    .map(item => `<button type="button" class="chip ${genre === item ? 'active' : ''}" data-genre="${item}" aria-pressed="${item === genre}">${item}</button>`).join('');
  document.getElementById('heading').textContent = view === 'explore' ? 'Explore anime' : 'My list';
  document.getElementById('count').textContent = found.length + ' title' + (found.length === 1 ? '' : 's');
  const surprise = document.getElementById('surprise');
  surprise.disabled = found.length === 0;
  surprise.title = found.length ? 'Pick from the titles shown' : 'No titles to choose from';
  for (const id of ['explore', 'list']) {
    const active = (id === 'explore' && view === 'explore') || (id === 'list' && view === 'list');
    document.getElementById(id).classList.toggle('active', active);
    document.getElementById(id).setAttribute('aria-pressed', String(active));
  }
  document.getElementById('list').innerHTML = '♡ &nbsp; My list' + (saved.length ? ' (' + saved.length + ')' : '');
  grid.innerHTML = found.map(item => {
    const isSaved = saved.includes(item.id);
    return `<article class="tile"><div class="cover" style="background:linear-gradient(135deg,${item.color})"><span class="genre">${escapeHTML(item.genre)}${item.type === 'movie' ? ' · Movie' : ''}</span><strong>${escapeHTML(item.name)}</strong></div><div class="body"><p>${escapeHTML(item.summary)}</p><div class="actions"><button type="button" data-detail="${item.id}">Where to watch</button><button type="button" data-save="${item.id}" class="${isSaved ? 'saved' : ''}" aria-label="${isSaved ? 'Remove' : 'Save'} ${escapeHTML(item.name)}">${isSaved ? '♥ Saved' : '♡ Save'}</button></div></div></article>`;
  }).join('');
  const empty = document.getElementById('empty');
  empty.hidden = found.length > 0;
  empty.textContent = view === 'list' && !saved.length
    ? (accountState.user && !accountState.verified ? 'Verify your email to load this account’s cloud list. Your guest list has not been changed.' : 'Your list is empty. Save a title from Explore to find it here.')
    : 'No matches in the starter catalogue. Try another genre or search.';
  const external = document.getElementById('external');
  external.hidden = !(view === 'explore' && query);
  document.getElementById('externalLink').href = justwatch(search.value.trim());
  renderAccount();
}

function accountInput() {
  return { email: document.getElementById('accountEmail').value.trim(), password: document.getElementById('accountPassword').value };
}
async function runAuth(action, needsPassword = false) {
  const { email, password } = accountInput();
  const emailField = document.getElementById('accountEmail');
  const passwordField = document.getElementById('accountPassword');
  if (!emailField.checkValidity()) { emailField.reportValidity(); return; }
  if (needsPassword && !passwordField.checkValidity()) { passwordField.reportValidity(); return; }
  authBusy = true; renderAccount();
  try { await action(email, password); }
  finally { authBusy = false; passwordField.value = ''; render(); }
}

document.getElementById('filters').onclick = event => {
  const button = event.target.closest('[data-genre]');
  if (button) { genre = button.dataset.genre; render(); }
};
grid.onclick = event => {
  const saveButton = event.target.closest('[data-save]');
  const detailButton = event.target.closest('[data-detail]');
  if (saveButton) void accounts.toggleSaved(saveButton.dataset.save);
  if (detailButton) showDetails(titles.find(item => item.id === detailButton.dataset.detail));
};
search.oninput = render;
document.getElementById('explore').onclick = () => { view = 'explore'; genre = 'All'; search.value = ''; render(); };
document.getElementById('list').onclick = () => { view = 'list'; genre = 'All'; search.value = ''; render(); };
document.getElementById('close').onclick = () => dialog.close();
document.getElementById('sortOrder').onchange = render;
document.getElementById('resetFilters').onclick = () => { view = 'explore'; genre = 'All'; search.value = ''; document.getElementById('sortOrder').value = 'original'; render(); };
document.getElementById('surprise').onclick = () => {
  const visible = Array.from(grid.querySelectorAll('[data-detail]'), button => titles.find(item => item.id === button.dataset.detail)).filter(Boolean);
  if (visible.length) showDetails(visible[Math.floor(Math.random() * visible.length)]);
};
document.getElementById('signIn').onclick = () => void runAuth((email, password) => accounts.login(email, password), true);
document.getElementById('signUp').onclick = () => void runAuth((email, password) => accounts.signup(email, password), true);
document.getElementById('resetPassword').onclick = () => void runAuth(email => accounts.resetPassword(email));
document.getElementById('signOut').onclick = async () => { authBusy = true; renderAccount(); try { await accounts.logout(); } finally { authBusy = false; render(); } };
document.getElementById('resendVerification').onclick = async () => { authBusy = true; renderAccount(); try { await accounts.resendVerification(); } finally { authBusy = false; render(); } };
document.getElementById('refreshVerification').onclick = async () => { authBusy = true; renderAccount(); try { await accounts.refreshVerification(); } finally { authBusy = false; render(); } };
document.getElementById('retrySync').onclick = async () => { authBusy = true; renderAccount(); try { await accounts.retrySync(); } finally { authBusy = false; render(); } };

accountState = accounts.getState();
accounts.subscribe(state => { accountState = state; render(); });
