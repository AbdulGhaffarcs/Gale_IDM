'use strict';
const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { EventEmitter } = require('events');

const bundled = path.join(process.resourcesPath || '', 'video-deps');
const localTools = fs.existsSync(path.join(bundled, 'yt_dlp', '__main__.py'));
const DENO_BIN = path.join(os.homedir(), '.deno', 'bin');
const YTDLP_BIN = path.join(os.homedir(), '.local', 'bin');
const YTDLP_UPDATE_MARKER = path.join(os.homedir(), '.cache', 'gale', 'yt-dlp-update-check');
const YTDLP_UPDATE_INTERVAL = 24 * 60 * 60 * 1000;
let updatePromise = null;

function getEnhancedPath() {
  return [DENO_BIN, YTDLP_BIN, process.env.PATH].filter(Boolean).join(':');
}

const YTDLP_URL_PATTERNS = [
  /^https?:\/\/(?:www\.)?youtube\.com\//i,
  /^https?:\/\/youtu\.be\//i,
  /^https?:\/\/(?:(?:www|player)\.)?vimeo\.com\//i,
  /^https?:\/\/(?:www\.)?dailymotion\.com\//i,
  /^https?:\/\/(?:www\.)?twitch\.tv\//i,
  /^https?:\/\/(?:www\.)?facebook\.com\/.*\/videos/i,
  /^https?:\/\/(?:www\.)?instagram\.com\//i,
  /^https?:\/\/(?:www\.)?tiktok\.com\//i,
  /^https?:\/\/(?:www\.)?twitter\.com\//i,
  /^https?:\/\/(?:www\.)?x\.com\//i,
  /^https?:\/\/(?:www\.)?reddit\.com\//i,
  /^https?:\/\/streamable\.com\//i,
  /^https?:\/\/(?:www\.)?nicovideo\.jp\//i,
  /^https?:\/\/(?:www\.)?bilibili\.com\//i,
  /^https?:\/\/(?:www\.)?soundcloud\.com\//i,
  /^https?:\/\/(?:www\.)?vine\.co\//i,
  /^https?:\/\/(?:www\.)?tumblr\.com\//i,
];

function hostnameOf(url) {
  try {
    return new URL(String(url).trim()).hostname.toLowerCase();
  } catch (_) {
    return '';
  }
}

function isYouTubeUrl(url) {
  const hostname = hostnameOf(url);
  return hostname === 'youtu.be' || hostname === 'youtube.com' || hostname.endsWith('.youtube.com');
}

function isStreamingUrl(url) {
  if (!url) return false;
  const u = url.trim();
  const directFileRe = /\.(zip|rar|7z|tar|gz|bz2|xz|tgz|exe|msi|deb|rpm|appimage|dmg|pkg|apk|iso|mp4|mkv|mov|avi|webm|mp3|flac|wav|ogg|pdf|docx?|xlsx?|pptx?|epub|txt|csv|json|xml|html|css|js|py|java|c|cpp|rs|go)(\?[^]*)?$/i;
  if (directFileRe.test(u)) return false;
  if (!hostnameOf(u)) return false;
  if (isYouTubeUrl(u)) return true;
  return YTDLP_URL_PATTERNS.some((re) => re.test(u));
}

/**
 * Ordered `player_client` values tried for YouTube downloads.
 *
 * YouTube's default (unqualified) client set frequently yields metadata fine but
 * hands back media URLs that are rejected with `HTTP Error 403: Forbidden`, so
 * relying on it makes every YouTube download fail. Naming a client explicitly
 * avoids that. Which clients work rotates over time - some get throttled, some
 * start requiring a PO token - so `downloadVideo` walks this list and retries on
 * the next entry whenever a run fails. `null` means "no --extractor-args", i.e.
 * let yt-dlp pick, which is kept as the last resort.
 *
 * The high-resolution clients (web_embedded / *_creator) are preferred because
 * they still expose 1080p+ streams, while mweb / tv_simply / web are the
 * dependable-but-360p-only fallbacks.
 */
const YOUTUBE_CLIENT_ATTEMPTS = [
  'web_embedded',
  'mweb',
  'tv_simply',
  'web',
  'android_vr',
  'android_creator',
  'ios_creator',
  null,
];

function findYtDlp() {
  return [...(localTools ? [path.join(bundled, 'gale-yt-dlp')] : []), path.join(YTDLP_BIN, 'yt-dlp'), 'yt-dlp', '/usr/bin/yt-dlp', '/usr/local/bin/yt-dlp'];
}

function readUpdateMarker() {
  try {
    return Number(fs.readFileSync(YTDLP_UPDATE_MARKER, 'utf8')) || 0;
  } catch (_) {
    return 0;
  }
}

function writeUpdateMarker() {
  try {
    fs.mkdirSync(path.dirname(YTDLP_UPDATE_MARKER), { recursive: true });
    fs.writeFileSync(YTDLP_UPDATE_MARKER, String(Date.now()));
  } catch (_) {
    // A failed marker only means the next request may check again.
  }
}

async function refreshYtDlp(bin) {
  if (bin !== path.join(YTDLP_BIN, 'yt-dlp') || Date.now() - readUpdateMarker() < YTDLP_UPDATE_INTERVAL) {
    return;
  }
  if (updatePromise) return updatePromise;

  updatePromise = new Promise((resolve) => {
    execFile(bin, ['-U'], {
      timeout: 60000,
      env: { ...process.env, PATH: getEnhancedPath() },
    }, () => {
      writeUpdateMarker();
      resolve();
    });
  }).finally(() => {
    updatePromise = null;
  });
  return updatePromise;
}

function commonYtDlpArgs(opts = {}) {
  const args = [
    '--no-warnings',
    ...(localTools ? [] : ['--remote-components', 'ejs:github']),
    '--socket-timeout', '15', '--retries', '5', '--fragment-retries', '5',
    '--extractor-retries', '3', '--abort-on-unavailable-fragments',
    '--retry-sleep', 'http:exp=1:8', '--retry-sleep', 'fragment:exp=1:8',
  ];
  // Only YouTube needs a pinned player client; passing --extractor-args for
  // other extractors can break sites that do not define that option.
  const { url, playerClient, noPlaylist = true } = opts;
  if (isYouTubeUrl(url)) {
    args.push('--force-ipv4', '--js-runtimes', 'node');
  }
  if (noPlaylist) args.splice(1, 0, '--no-playlist');
  if (playerClient && isYouTubeUrl(url)) {
    args.push('--extractor-args', `youtube:player_client=${playerClient}`);
  }
  if (['firefox', 'chrome', 'chromium', 'brave', 'edge'].includes(opts.browser)) {
    args.push('--cookies-from-browser', opts.browser);
  }
  return args;
}

function enhanceYtDlpError(message) {
  const text = String(message || '').trim() || 'yt-dlp failed';
  if (/sign in|not a bot|captcha|age[- ]restricted|private video|members-only|http error 403|po token/i.test(text)) {
    return `${text}\n\nYouTube blocked this request. Try updating yt-dlp and verify that the video is public and available in your region.`;
  }
  return text;
}

/**
 * Failures that another player client cannot fix, so retrying them would just
 * make the user wait through every client before seeing the real reason.
 * Deliberately narrow: 403s, bot checks and throttling are all retryable.
 */
function isPermanentYtDlpError(text) {
  return /private video|this video has been removed|video unavailable|account associated with this video has been terminated|unsupported url|incomplete youtube id|not available in your country|geo[- ]?restricted|drm|paid member|members[- ]only|confirm your age|age[- ]restricted/i.test(
    String(text || '')
  );
}

function formatSpecForQuality(quality) {
  if (quality === 'audio') {
    return 'bestaudio[ext=m4a]/bestaudio';
  }

  const height = quality && quality !== 'best' ? parseInt(quality, 10) : null;
  if (Number.isFinite(height)) {
    return [
      `bestvideo[height<=${height}]+bestaudio/best[height<=${height}]`,
      `bestvideo[height<=${height}][ext=mp4]+bestaudio[ext=m4a]`,
      `best[height<=${height}]`,
      'best',
    ].join('/');
  }

  return 'bestvideo+bestaudio/best';
}

async function checkYtDlpAvailable() {
  const candidates = findYtDlp();
  for (const bin of candidates) {
    try {
      await new Promise((resolve, reject) => {
        execFile(bin, ['--version'], { timeout: 5000, env: { ...process.env, PATH: getEnhancedPath() } }, (err, stdout) => {
          if (err) reject(err);
          else resolve(stdout.trim());
        });
      });
      await refreshYtDlp(bin);
      return bin;
    } catch (_) {
      continue;
    }
  }
  return null;
}

async function getVideoInfo(url, opts = {}) {
  const bin = await checkYtDlpAvailable();
  if (!bin) throw new Error('yt-dlp is not installed. Install it with: pip install yt-dlp');

  return new Promise((resolve, reject) => {
    const proc = spawn(bin, [
      ...commonYtDlpArgs({ ...opts, url }),
      '--dump-json',
      url,
    ], {
      timeout: 60000,
      env: { ...process.env, PATH: getEnhancedPath() },
    });

    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (chunk) => { stdout += chunk; });
    proc.stderr.on('data', (chunk) => { stderr += chunk; });

    proc.on('close', (code) => {
      if (code !== 0) {
        return reject(new Error(enhanceYtDlpError(stderr || `yt-dlp exited with code ${code}`)));
      }
      try {
        const info = JSON.parse(stdout);
        const formats = (info.formats || []).map((f) => ({
          formatId: f.format_id,
          ext: f.ext,
          resolution: f.resolution || 'audio only',
          fps: f.fps || null,
          vcodec: f.vcodec || 'none',
          acodec: f.acodec || 'none',
          filesize: f.filesize || f.filesize_approx || null,
          tbr: f.tbr || null,
          note: f.format_note || '',
          quality: f.quality || '',
          hasVideo: f.vcodec !== 'none',
          hasAudio: f.acodec !== 'none',
        }));

        resolve({
          title: info.title || 'Untitled',
          thumbnail: info.thumbnail || null,
          duration: info.duration || null,
          uploader: info.uploader || null,
          webpageUrl: info.webpage_url || url,
          formats,
        });
      } catch (e) {
        reject(new Error(enhanceYtDlpError(`Failed to parse yt-dlp output: ${e.message}`)));
      }
    });

    proc.on('error', (err) => {
      reject(new Error(enhanceYtDlpError(`Failed to run yt-dlp: ${err.message}`)));
    });
  });
}

/**
 * Resolve a YouTube playlist without fetching media.  The returned entries use
 * plain watch URLs so each queued item is downloaded as one video, rather than
 * re-expanding the playlist when its turn begins.
 */
async function getPlaylistInfo(url, opts = {}) {
  if (!isYouTubeUrl(url)) throw new Error('Playlist downloads are available for YouTube URLs only.');
  const bin = await checkYtDlpAvailable();
  if (!bin) throw new Error('yt-dlp is not installed. Install it with: pip install yt-dlp');

  return new Promise((resolve, reject) => {
    const proc = spawn(bin, [
      ...commonYtDlpArgs({ url, noPlaylist: false, browser: opts.browser }),
      '--flat-playlist',
      '--dump-single-json',
      url,
    ], {
      timeout: 60000,
      env: { ...process.env, PATH: getEnhancedPath() },
    });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (chunk) => { stdout += chunk; });
    proc.stderr.on('data', (chunk) => { stderr += chunk; });
    proc.on('close', (code) => {
      if (code !== 0) return reject(new Error(enhanceYtDlpError(stderr || `yt-dlp exited with code ${code}`)));
      try {
        const info = JSON.parse(stdout);
        const entries = (info.entries || []).map((entry, index) => {
          const id = entry.id || '';
          const watchUrl = entry.webpage_url || (id ? `https://www.youtube.com/watch?v=${encodeURIComponent(id)}` : null);
          return { index: entry.playlist_index || index + 1, title: entry.title || `Video ${index + 1}`, url: watchUrl };
        }).filter((entry) => entry.url);
        if (!entries.length) throw new Error('This playlist has no downloadable videos.');
        resolve({ title: info.title || 'YouTube Playlist', entries });
      } catch (err) {
        reject(new Error(enhanceYtDlpError(`Failed to parse playlist information: ${err.message}`)));
      }
    });
    proc.on('error', (err) => reject(new Error(enhanceYtDlpError(`Failed to run yt-dlp: ${err.message}`))));
  });
}

function downloadVideo(url, opts = {}) {
  const {
    outputDir,
    outputFilename,
    quality,
  } = opts;

  const emitter = new EventEmitter();
  let proc = null;
  let cancelled = false;

  const emitter_api = {
    kill: () => {
      cancelled = true;
      const child = proc;
      if (child) {
        child.kill('SIGTERM');
        setTimeout(() => { if (child.exitCode == null && !child.signalCode) child.kill('SIGKILL'); }, 3000).unref();
      }
    },
    process: null,
  };

  (async () => {
    const bin = await checkYtDlpAvailable();
    if (!bin) {
      emitter.emit('error', new Error('yt-dlp is not installed. Install it with: pip install yt-dlp'));
      return;
    }

    const formatSpec = formatSpecForQuality(quality);

    const escapeTemplate = value => value.replaceAll('%', '%%');
    const safeName = outputFilename
      ? escapeTemplate(outputFilename.replace(/[\/\0]/g, '_'))
      : '%(title).160B [%(id)s]';
    const outputTemplate = path.join(escapeTemplate(outputDir || '.'), `${safeName}.%(ext)s`);

    const attempts = isYouTubeUrl(url) && !opts.browser
      ? [null, ...YOUTUBE_CLIENT_ATTEMPTS.filter(Boolean)] : [null];

    /** Spawn one yt-dlp run and resolve with its exit code. */
    const runOnce = (playerClient) => new Promise((resolve) => {
      const args = [
        ...commonYtDlpArgs({ url, playerClient, browser: opts.browser }),
        '--no-simulate',
        '--print', 'before_dl:GALE_INFO %(.{title,filename})j',
        '--print', 'after_move:GALE_FILE %(filepath)j',
        '--newline',
        '--progress',
        '-f', formatSpec,
        '-o', outputTemplate,
        '--continue',
        '--part',
        '--no-overwrites',
        url,
      ];

      proc = spawn(bin, args, {
        timeout: 0,
        env: { ...process.env, PATH: getEnhancedPath() },
      });
      emitter_api.process = proc;

      let stderr = '';
      let settled = false;
      let spawnFailed = false;

      const child = proc;
      const lookupTimer = setTimeout(() => {
        stderr = 'Video lookup timed out. Check your connection and resume the download.';
        child.kill('SIGTERM');
      }, 60000);
      let finalPath;
      const { createInterface } = require('readline');
      const lines = createInterface({ input: proc.stdout });
      lines.on('line', line => {
        if (cancelled) return;
        try {
          if (line.startsWith('GALE_INFO ')) {
            clearTimeout(lookupTimer);
            const { title, filename } = JSON.parse(line.slice(10));
            if (filename) emitter.emit('metadata', { title, filename });
          } else if (line.startsWith('GALE_FILE ')) {
            finalPath = JSON.parse(line.slice(10));
          }
        } catch { /* Ignore malformed optional metadata. */ }
        const pct = line.match(/\[download\]\s+([\d.]+)%/);
        if (pct) emitter.emit('progress', {
          percent: Number(pct[1]),
          speed: line.match(/at\s+(\S+\/s)/)?.[1] || '',
          eta: line.match(/ETA\s+(\S+)/)?.[1] || '',
        });
      });
      proc.stderr.setEncoding('utf8');
      proc.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-8192); });
      const finish = (code) => {
        if (settled) return;
        clearTimeout(lookupTimer);
        settled = true;
        if (proc && !proc.killed) proc = null;
        emitter_api.process = null;
        if (code === 0 && !cancelled) {
          if (!finalPath || !fs.existsSync(finalPath)) {
            stderr = 'Could not locate the finished file';
            code = 1;
            spawnFailed = true;
          } else emitter.emit('destination', finalPath);
        }
        resolve({ code, stderr, spawnFailed });
      };

      proc.on('close', (code) => finish(code));
      proc.on('error', (err) => {
        stderr += err.message;
        // The binary vanished or is not executable - no client choice helps.
        spawnFailed = true;
        finish(null);
      });
    });

    let lastError = null;
    let refreshed = false;
    for (const playerClient of attempts) {
      if (cancelled) return;
      const { code, stderr, spawnFailed } = await runOnce(playerClient);
      if (cancelled) return;
      if (code === 0) {
        emitter.emit('done', { success: true });
        return;
      }
      lastError = new Error(enhanceYtDlpError(stderr || `yt-dlp exited with code ${code}`));
      if (spawnFailed) break;
      if (isPermanentYtDlpError(stderr) || /HTTP Error (401|429)|sign in|login required|no space left|permission denied/i.test(stderr)) break;
      if (/HTTP Error (403|410|5\d\d)|timed out|connection reset|remote end closed/i.test(stderr)) {
        if (refreshed) break;
        refreshed = true;
        attempts.splice(attempts.indexOf(playerClient) + 1, 0, playerClient);
        await new Promise(resolve => setTimeout(resolve, 2000));
      } else if (!/format is not available|no video formats|unsupported client|po token/i.test(stderr)) break;
      // Retry the next client. --continue resumes any bytes already fetched, and
      // the destination is fixed by the output template, so retrying is cheap.
    }
    emitter.emit('error', lastError || new Error('yt-dlp failed'));
  })();

  return { emitter, api: emitter_api };
}

module.exports = {
  isStreamingUrl,
  isYouTubeUrl,
  checkYtDlpAvailable,
  getVideoInfo,
  getPlaylistInfo,
  downloadVideo,
};
