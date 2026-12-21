import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const challengeId = /^[a-f0-9]{48}$/;
const otp = /^\d{6}$/;
const ttl = 5 * 60_000;
const verifiedTtl = 15 * 60_000;
const cooldown = 30_000;
const maxAttempts = 5;

export function normalizeContacts(value) {
  if (typeof value?.email !== 'string' || typeof value?.phone !== 'string' ||
      value.email.length > 254 || value.phone.length > 32) return null;
  const email = value.email.trim();
  const parts = email.split('@');
  if (parts.length !== 2 || !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}$/.test(parts[0]) ||
      parts[0].startsWith('.') || parts[0].endsWith('.') || parts[0].includes('..') ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(parts[1])) return null;
  const input = value.phone.trim();
  if (!/^\+[0-9 ()-]+$/.test(input)) return null;
  const phone = input.replace(/[ ()-]/g, '');
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) return null;
  return { email: parts[0] + '@' + parts[1].toLowerCase(), phone };
}

export function loopbackPeer(req) {
  return ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
    !['forwarded','x-forwarded-for','x-forwarded-host','x-forwarded-proto','x-real-ip'].some(h=>h in req.headers);
}

// This implementation is for a single-process, loopback-only demo. The deliver
// callback must not log or return codes on any public surface.
export function demoVerification(deliver, now=Date.now, demoCodes) {
  const entries = new Map();
  const sent = new Map();
  const key = randomBytes(32);
  const digest = (id, channel, code) => createHmac('sha256',key).update(id+':'+channel+':'+code).digest();
  const makeCode = () => String(randomInt(1_000_000)).padStart(6,'0');
  function get(id) {
    if (typeof id !== 'string' || !challengeId.test(id)) return null;
    const row = entries.get(id);
    if (!row || row.until<=now()) { entries.delete(id); return null; }
    return row;
  }
  return {
    async create(values) {
      const contacts = normalizeContacts(values);
      if (!contacts) return {status:400,error:'Enter a valid email and a phone number with country code, e.g. +12025550123.'};
      const at=now();
      for (const [id,row] of entries) if (row.until<=at) entries.delete(id);
      for (const [recipient,end] of sent) if (end<=at) sent.delete(recipient);
      const destinations=[contacts.email.toLowerCase(),contacts.phone];
      if (entries.size>=256 || sent.size>=512 || destinations.some(x=>sent.has(x)))
        return {status:429,error:'Wait at least 30 seconds before requesting new codes.'};
      for (const dest of destinations) sent.set(dest,at+cooldown);
      const id=randomBytes(24).toString('hex');
      const emailCode=demoCodes?.emailCode ?? makeCode();
      let phoneCode=demoCodes?.phoneCode;
      if (!phoneCode) do { phoneCode=makeCode(); } while (phoneCode===emailCode);
      const row={contacts,until:at+ttl,attempts:0,email:digest(id,'email',emailCode),phone:digest(id,'phone',phoneCode)};
      entries.set(id,row);
      try { await deliver({emailCode,phoneCode}); }
      catch { entries.delete(id); return {status:503,error:'Could not issue verification codes. Try again later.'}; }
      return {status:201,body:{challengeId:id,expiresIn:ttl/1000}};
    },
    verify(values) {
      const {challengeId:id,emailCode,phoneCode}=values ?? {};
      const row=get(id);
      const failure={status:400,error:'The codes are incorrect or expired. Check both codes or request new ones.'};
      if (!row || row.verifiedAt) return failure;
      row.attempts++;
      if (typeof emailCode==='string' && typeof phoneCode==='string' && otp.test(emailCode) && otp.test(phoneCode)) {
        const a=timingSafeEqual(row.email,digest(id,'email',emailCode));
        const b=timingSafeEqual(row.phone,digest(id,'phone',phoneCode));
        if(a && b){
          row.verifiedAt=new Date(now()).toISOString();
          row.until=now()+verifiedTtl;
          delete row.email; delete row.phone;
          return {status:200,body:{verified:true}};
        }
      }
      if (row.attempts>=maxAttempts) entries.delete(id);
      return failure;
    },
    check(id,contacts) {
      const row=get(id);
      return row?.verifiedAt && contacts.email===row.contacts.email && contacts.phone===row.contacts.phone ? row.verifiedAt : null;
    },
    consume(id) { entries.delete(id); }
  };
}
