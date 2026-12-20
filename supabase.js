// Small server-only Supabase REST/Storage client. This uses Node's built-in fetch,
// so the project does not need an extra runtime package just for Supabase access.
const makeError = (payload, status) => ({
  message: payload?.message || payload?.error_description || payload?.error || `Supabase request failed (${status})`,
  details: payload?.details,
  hint: payload?.hint,
  code: payload?.code,
  status,
});

export function createClient(projectUrl, serviceRoleKey) {
  const origin = String(projectUrl).replace(/\/$/, '');
  const headers = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
  };

  async function request(url, options = {}) {
    try {
      const response = await fetch(url, { ...options, headers: { ...headers, ...(options.headers || {}) } });
      const text = await response.text();
      let payload = null;
      if (text) {
        try { payload = JSON.parse(text); } catch { payload = text; }
      }
      if (!response.ok) return { data: null, error: makeError(payload, response.status) };
      return { data: payload, error: null };
    } catch (error) {
      return { data: null, error: { message: error.message || 'Could not reach Supabase.' } };
    }
  }

  class Query {
    constructor(table) {
      this.table = table;
      this.method = 'GET';
      this.query = new URLSearchParams();
      this.body = undefined;
      this.prefer = [];
      this.singleMode = '';
      this.executed = null;
    }
    select(columns = '*') {
      this.query.set('select', columns);
      if (this.method !== 'GET') this.prefer.push('return=representation');
      return this;
    }
    insert(values) { this.method = 'POST'; this.body = values; return this; }
    upsert(values, options = {}) {
      this.method = 'POST'; this.body = values;
      this.prefer.push(options.ignoreDuplicates ? 'resolution=ignore-duplicates' : 'resolution=merge-duplicates');
      if (options.onConflict) this.query.set('on_conflict', options.onConflict);
      return this;
    }
    update(values) { this.method = 'PATCH'; this.body = values; return this; }
    delete() { this.method = 'DELETE'; return this; }
    eq(column, value) { this.query.append(column, `eq.${value}`); return this; }
    neq(column, value) { this.query.append(column, `neq.${value}`); return this; }
    in(column, values) {
      const formatted = (values || []).map(value => {
        if (typeof value === 'number') return String(value);
        return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
      });
      this.query.append(column, `in.(${formatted.join(',')})`);
      return this;
    }
    order(column, options = {}) {
      const current = this.query.get('order');
      const next = `${column}.${options.ascending === false ? 'desc' : 'asc'}`;
      this.query.set('order', current ? `${current},${next}` : next);
      return this;
    }
    single() { this.singleMode = 'single'; return this.execute(); }
    maybeSingle() { this.singleMode = 'maybe'; return this.execute(); }
          async execute() {
        if (this.executed) return this.executed;

        this.executed = (async () => {
          const url = `${origin}/rest/v1/${encodeURIComponent(this.table)}${this.query.size ? `?${this.query}` : ''}`;

          const requestHeaders = {
            'Content-Type': 'application/json'
          };

          if (this.prefer.length) {
            requestHeaders.Prefer = [...new Set(this.prefer)].join(',');
          }

          const result = await request(url, {
            method: this.method,
            headers: requestHeaders,
            body: this.body === undefined
              ? undefined
              : JSON.stringify(this.body),
          });

          if (result.error) return result;

          if (this.singleMode) {
            const rows = Array.isArray(result.data)
              ? result.data
              : (result.data ? [result.data] : []);

            if (
              rows.length > 1 ||
              (this.singleMode === 'single' && rows.length !== 1)
            ) {
              return {
                data: null,
                error: {
                  message: `Expected ${this.singleMode === 'single' ? 'one' : 'zero or one'} row; received ${rows.length}.`
                }
              };
            }

            return { data: rows[0] || null, error: null };
          }

          return result;
        })();

        return this.executed;
      }
    then(resolve, reject) { return this.execute().then(resolve, reject); }
  }

  const storage = {
    from(bucket) {
      const bucketPath = encodeURIComponent(bucket);
      return {
        async upload(key, body, options = {}) {
          const objectPath = String(key).split('/').map(encodeURIComponent).join('/');
          const url = `${origin}/storage/v1/object/${bucketPath}/${objectPath}`;
          return request(url, {
            method: 'POST',
            headers: {
              'Content-Type': options.contentType || 'application/octet-stream',
              'Cache-Control': `max-age=${options.cacheControl || '3600'}`,
              'x-upsert': options.upsert ? 'true' : 'false',
            },
            body,
          });
        },
        async remove(keys = []) {
          return request(`${origin}/storage/v1/object/${bucketPath}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prefixes: keys }),
          });
        },
        async createSignedUrl(key, expiresIn = 900) {
          const objectPath = String(key).split('/').map(encodeURIComponent).join('/');
          const result = await request(`${origin}/storage/v1/object/sign/${bucketPath}/${objectPath}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ expiresIn }),
          });
          if (result.error) return result;
          const raw = result.data?.signedURL || result.data?.signedUrl;
          if (!raw) return { data: null, error: { message: 'Supabase did not return a signed file URL.' } };
          let signedUrl = raw;
          if (!/^https?:\/\//i.test(raw)) {
            signedUrl = raw.startsWith('/storage/v1/') ? `${origin}${raw}` : `${origin}/storage/v1${raw.startsWith('/') ? '' : '/'}${raw}`;
          }
          return { data: { signedUrl }, error: null };
        },
      };
    },
  };

  return {
    from: table => new Query(table),
    storage,
    async rpc(functionName, args = {}) {
      return request(`${origin}/rest/v1/rpc/${encodeURIComponent(functionName)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      });
    },
  };
}
