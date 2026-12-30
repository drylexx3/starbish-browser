'use strict';

// Modo Rewards (opt-in, v1.8.0): Microsoft Rewards da puntos por buscar
// en Bing con la cuenta Microsoft iniciada. Starbish busca anónimo y
// amnésico por defecto, así que no acredita nada. Si Daniel activa este
// modo, la sesión de Microsoft vive en una partición persistente separada
// y aislada (persist:starbish-rewards) y SOLO las peticiones de
// búsqueda/sugerencias a Bing llevan esas cookies, pa' que Microsoft
// acredite los puntos. La página de resultados sigue siendo Starbish;
// nunca se navega a bing.com. El resto de la navegación sigue amnésica.
//
// Starbish nunca ve ni guarda la contraseña: el login ocurre en la
// página real de Microsoft dentro de esa partición.
//
// Intercambio honesto: con Rewards activo, tus búsquedas van asociadas a
// tu cuenta Microsoft. Recompensa o anonimato: las dos no van juntas.

const REWARDS_PARTITION = 'persist:starbish-rewards';
const REWARDS_HOME_URL = 'https://rewards.bing.com/';
// rewards.bing.com redirige al login real de Microsoft si no hay sesión.
const REWARDS_LOGIN_URL = 'https://rewards.bing.com/';

// Cookies que solo existen con sesión Microsoft iniciada en Bing/Rewards.
// _U es la cookie de autenticación de Bing; RPSSecAuth/RPSAuth son las de
// Rewards/Live. MUID y compañía NO cuentan: existen también anónimo.
const AUTH_COOKIE_NAMES = ['_U', '_C_Auth', 'RPSSecAuth', 'RPSAuth'];

function cookieDomain(cookie) {
  return String((cookie && cookie.domain) || '').replace(/^\./, '').toLowerCase();
}

function isMicrosoftCookie(cookie) {
  const domain = cookieDomain(cookie);
  return domain === 'bing.com' || domain.endsWith('.bing.com')
    || domain === 'microsoft.com' || domain.endsWith('.microsoft.com')
    || domain === 'live.com' || domain.endsWith('.live.com')
    || domain === 'microsoftonline.com' || domain.endsWith('.microsoftonline.com');
}

function isSignedIn(cookies) {
  if (!Array.isArray(cookies)) return false;
  return cookies.some((cookie) => cookie
    && AUTH_COOKIE_NAMES.includes(cookie.name)
    && typeof cookie.value === 'string' && cookie.value.length > 0
    && isMicrosoftCookie(cookie));
}

// Solo se adjuntan cookies con el modo activo Y sesión iniciada.
// Sin eso, la búsqueda es anónima como siempre: cero cambios.
function shouldUseRewards(settings, signedIn) {
  return Boolean(settings && settings.rewardsEnabled === true && signedIn === true);
}

function domainMatches(hostname, cookieDomainValue) {
  const host = String(hostname || '').toLowerCase();
  const domain = String(cookieDomainValue || '').replace(/^\./, '').toLowerCase();
  if (!host || !domain) return false;
  return host === domain || host.endsWith(`.${domain}`);
}

// Cabecera Cookie pa' una URL concreta (ruta de respaldo si session.fetch
// no estuviera disponible; la ruta principal deja que Chromium adjunte
// las cookies de la partición Rewards él mismo).
function cookieHeaderForUrl(cookies, url) {
  if (!Array.isArray(cookies)) return '';
  let parsed;
  try { parsed = new URL(url); } catch { return ''; }
  const nowSeconds = Date.now() / 1000;
  const pairs = [];
  for (const cookie of cookies) {
    if (!cookie || !cookie.name || typeof cookie.value !== 'string') continue;
    if (!domainMatches(parsed.hostname, cookie.domain)) continue;
    const cookiePath = cookie.path || '/';
    if (!parsed.pathname.startsWith(cookiePath)) continue;
    if (cookie.secure && parsed.protocol !== 'https:') continue;
    if (cookie.expirationDate && cookie.expirationDate <= nowSeconds) continue;
    pairs.push(`${cookie.name}=${cookie.value}`);
  }
  return pairs.join('; ');
}

function toPoints(value) {
  const n = Number(String(value).replace(/[.,\s]/g, ''));
  return Number.isFinite(n) && n >= 0 && n <= 10000000 ? Math.floor(n) : null;
}

// Lee el saldo de puntos del HTML de rewards.bing.com solo si aparece de
// forma inequívoca en datos estructurados. Si no se puede leer fiable,
// devuelve null y la UI muestra solo "sesión iniciada": nada inventado.
function parseRewardsStatus(html) {
  const source = String(html || '');
  const status = { points: null, dailyEarned: null, dailyGoal: null };
  const pointsPatterns = [
    /"pointsBalance"\s*:\s*"?([\d.,]+)"?/i,
    /"availablePoints"\s*:\s*"?([\d.,]+)"?/i,
    /"balance"\s*:\s*"?([\d.,]+)"?\s*,\s*"[^"]*(?:point|reward)/i,
    /data-points-balance="([\d.,]+)"/i,
  ];
  for (const pattern of pointsPatterns) {
    const match = source.match(pattern);
    if (match) {
      status.points = toPoints(match[1]);
      if (status.points !== null) break;
    }
  }
  const daily = source.match(/"dailyPointsEarned"\s*:\s*"?([\d.,]+)"?/i)
    || source.match(/"pointsEarnedToday"\s*:\s*"?([\d.,]+)"?/i);
  if (daily) status.dailyEarned = toPoints(daily[1]);
  const goal = source.match(/"dailyPointsGoal"\s*:\s*"?([\d.,]+)"?/i)
    || source.match(/"dailyGoal"\s*:\s*"?([\d.,]+)"?/i);
  if (goal) status.dailyGoal = toPoints(goal[1]);
  return status;
}

module.exports = {
  REWARDS_PARTITION,
  REWARDS_HOME_URL,
  REWARDS_LOGIN_URL,
  AUTH_COOKIE_NAMES,
  isSignedIn,
  shouldUseRewards,
  cookieHeaderForUrl,
  parseRewardsStatus,
};
