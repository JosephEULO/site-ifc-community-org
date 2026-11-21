// Pure rules, kept apart from the database so they are easy to test.

// challenge_dates stages, by meaning:
//   signup.at  = sign up opens
//   kickoff.at = sign up closes, prompt revealed, making starts
//   make.at    = informational
//   upload.at  = upload deadline (late grace runs after it)
//   screen.at  = screening starts
//   winners.at = winners announced
export function stageTimes(dates) {
  const t = {};
  for (const d of dates || []) t[d.stage] = Date.parse(d.at);
  return t;
}

export function windows(challenge, dates, now) {
  const t = stageTimes(dates);
  const graceMs = (challenge.late_grace_min ?? 30) * 60000;
  const st = challenge.status;
  const before = (k) => t[k] == null || now < t[k];
  const after = (k) => t[k] == null || now >= t[k];
  return {
    signupOpen: (st === 'signup' || st === 'live') && after('signup') && before('kickoff'),
    promptRevealed: st !== 'draft' && st !== 'signup' && t.kickoff != null && now >= t.kickoff,
    uploadOpen: (st === 'live') && after('kickoff') && (t.upload == null || now <= t.upload + graceMs),
    isLate: t.upload != null && now > t.upload && now <= t.upload + graceMs,
    afterDeadline: t.upload != null && now > t.upload + graceMs,
    votingOpen: st === 'judging',
    judgingOpen: st === 'judging' || (st === 'live' && t.upload != null && now > t.upload + graceMs),
    winnersOut: st === 'winners' || st === 'archived',
  };
}

// Judges score each criterion 0 to 10; the total is weighted out of 100.
export function weightedTotal(criteria, scores) {
  let sum = 0;
  for (const c of criteria) {
    const v = Number(scores?.[c.key]);
    if (!Number.isFinite(v) || v < 0 || v > 10) throw new RangeError('score_out_of_range:' + c.key);
    sum += (v / 10) * c.weight;
  }
  return Math.round(sum);
}

export function weightsOk(criteria) {
  return criteria.length > 0 && criteria.reduce((s, c) => s + Number(c.weight || 0), 0) === 100;
}

export const ORGANIZER_ROLES = ['super_admin', 'superadmin'];
export function isOrganizer(member, challenge, env) {
  const roles = (env?.ORGANIZER_ROLES ? env.ORGANIZER_ROLES.split(',').map(s => s.trim()) : ORGANIZER_ROLES);
  return roles.includes(member.platform_role) || (challenge && challenge.created_by === member.id);
}

export function clean(s, max = 2000) {
  if (s == null) return null;
  return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
}

export function slugify(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

// Upload kinds and their size caps in bytes. Release forms are always private.
export const UPLOAD_KINDS = {
  film: 8e9, camera_original: 20e9, poster: 25e6, crop: 25e6, still: 25e6, score: 2e9, stems: 4e9,
  script_pdf: 25e6, tape: 4e9, headshot: 25e6, release: 25e6, captions: 5e6, license: 25e6,
};
export const PRIVATE_KINDS = ['release', 'license'];
export const PART_BYTES = 50 * 1024 * 1024; // Workers free plan takes request bodies up to 100 MB, so files go up in 50 MB parts
