const VIDEO_DOMAINS = new Set([
  'youtube.com',
  'twitch.tv',
  'tiktok.com',
  'netflix.com',
  'vimeo.com',
  'bilibili.com',
  'crunchyroll.com',
  'dailymotion.com',
  'kick.com',
]);

const SOCIAL_DOMAINS = new Set([
  'reddit.com',
  'x.com',
  'twitter.com',
  'instagram.com',
  'facebook.com',
  'threads.net',
  'discord.com',
  'bsky.app',
  'tumblr.com',
  'pinterest.com',
]);

const GAMING_OR_FORUM_DOMAINS = new Set([
  'news.ycombinator.com',
  'ycombinator.com',
  'steampowered.com',
  'roblox.com',
  'chess.com',
  'lichess.org',
  '9gag.com',
  'imgur.com',
]);

export function formatAllowanceLabel(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (hours > 0 && mins > 0) return `${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h`;
  if (mins > 0) return `${mins}m`;
  return '0m';
}

export function formatDurationClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, '0')}m`;
  }
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${secs}s`;
}

function buildPools(domain: string, limitSeconds: number): string[] {
  const limitLabel = formatAllowanceLabel(limitSeconds);
  const isZeroLimit = limitSeconds <= 0;

  if (isZeroLimit) {
    return [
      `Heads up! You asked me to nudge you right away on ${domain}.`,
      `Boop! ${domain} is on your quick-nudge list today—let's stay on track!`,
      `Tiny ball pass! You just opened ${domain}. Ready to hop back to focus?`,
      `Squeak! ${domain} is set to 0m today—I'm keeping watch for you!`,
    ];
  }

  const base = [
    `Hey! You've hit your ${limitLabel} goal on ${domain} today—time for a quick refocus?`,
    `Boop! Your ${limitLabel} on ${domain} is up! Let's stretch and head back.`,
    `Special delivery! That was a ball pass because ${domain} passed ${limitLabel} today.`,
    `Squeak! ${domain} reached its ${limitLabel} limit. Your desktop buddy's rooting for you!`,
  ];

  if (VIDEO_DOMAINS.has(domain) || domain.endsWith('.youtube.com') || domain.endsWith('.twitch.tv')) {
    return [
      ...base,
      `Whoa, easy to get cozy watching ${domain}! You passed ${limitLabel} today—one last pause?`,
      `I kicked the ball so you wouldn't auto-play past ${limitLabel} on ${domain}!`,
    ];
  }

  if (SOCIAL_DOMAINS.has(domain)) {
    return [
      ...base,
      `Scroll check! You've spent ${limitLabel} on ${domain} today—shall we step back?`,
      `Paws up from scrolling ${domain}! You hit today's ${limitLabel} allowance.`,
    ];
  }

  if (GAMING_OR_FORUM_DOMAINS.has(domain)) {
    return [
      ...base,
      `Quick breather from ${domain}? That's ${limitLabel} logged for today!`,
      `Time fly check! You passed your ${limitLabel} cap on ${domain}.`,
    ];
  }

  return base;
}

export class WarningDialoguePicker {
  private recentIndices: number[] = [];

  public pick(domain: string, limitSeconds: number, rng: () => number = Math.random): string {
    const pool = buildPools(domain, limitSeconds);
    if (pool.length === 1) return pool[0];

    const availableIndices: number[] = [];
    for (let i = 0; i < pool.length; i++) {
      if (!this.recentIndices.includes(i)) {
        availableIndices.push(i);
      }
    }
    const candidates = availableIndices.length > 0 ? availableIndices : pool.map((_, i) => i);
    const chosenIndex = candidates[Math.floor(Math.max(0, Math.min(0.99999, rng())) * candidates.length)];

    this.recentIndices.push(chosenIndex);
    if (this.recentIndices.length > 3) {
      this.recentIndices.shift();
    }
    return pool[chosenIndex];
  }
}
