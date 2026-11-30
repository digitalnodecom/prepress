/**
 * Publish targets as separate fields (host, user, password, port, folder …) for the editor's
 * target form, next to the connection string. The string stays the stored form: fields are read
 * from it with the server's own parser and written back to it, so both views always agree.
 */
import { MASK, parseConnection } from '../../server/targets/connection.ts';

export { MASK };

export type FieldsKind = 'sftp' | 'ftps' | 'ftp' | 's3';

export interface ConnFields {
  kind: FieldsKind;
  host: string;
  port: string;
  user: string;
  /** Password (SFTP/FTP) or secret key (S3). MASK = the stored one, unchanged. */
  password: string;
  /** SFTP: "/abs/path" or "folder" inside the login folder ("" = the login folder). FTP: inside the login folder, "/abs" absolute. S3: key prefix. */
  path: string;
  /** SFTP private key file (optional). */
  key: string;
  /** S3 */
  bucket: string;
  accessKey: string;
  region: string;
  endpoint: string;
  /** S3 addressing as parsed; kept as is (no field). */
  pathStyle?: boolean;
}

export const DEFAULT_PORT: Record<FieldsKind, string> = { sftp: '22', ftps: '21', ftp: '21', s3: '' };

const BLANK: Omit<ConnFields, 'kind'> = { host: '', port: '', user: '', password: '', path: '', key: '', bucket: '', accessKey: '', region: '', endpoint: '' };

/** sftp:// (or ssh://), ftps://, ftp://, s3:// → its kind; anything else has no fields form. */
export function fieldsKind(connection: string): FieldsKind | null {
  const s = connection.trim().match(/^([a-z0-9]+):\/\//i)?.[1].toLowerCase();
  return s === 'sftp' || s === 'ssh' ? 'sftp' : s === 'ftps' || s === 'ftp' || s === 's3' ? s : null;
}

export function blankFields(kind: FieldsKind): ConnFields {
  return { kind, ...BLANK };
}

/** The fields of a connection string, or null when it has no fields form or can't be read. */
export function toFields(connection: string): ConnFields | null {
  const kind = fieldsKind(connection);
  if (!kind) return null;
  let p: ReturnType<typeof parseConnection>;
  try {
    p = parseConnection(connection);
  } catch {
    return null;
  }
  if (kind === 's3') {
    return { ...blankFields(kind), bucket: p.bucket ?? '', path: p.path ?? '', accessKey: p.accessKeyId ?? '', password: p.secretAccessKey ?? '', region: p.region ?? '', endpoint: p.endpoint ?? '', pathStyle: p.pathStyle };
  }
  const path = p.path === '.' || p.path === undefined ? '' : p.path;
  return { ...blankFields(kind), host: p.host ?? '', port: p.port ? String(p.port) : '', user: p.user ?? '', password: p.password ?? '', path, key: p.identityFile ?? '' };
}

const enc = (s: string) => (s === MASK ? MASK : encodeURIComponent(s));
/** Hosts, buckets and ports can't carry the characters that delimit the string. */
const clean = (s: string) => s.trim().replace(/[\s/@?#]/g, '');
/** A host name, or an IPv6 address in brackets (its colons stay). */
const cleanHost = (s: string) => (s.trim().startsWith('[') ? clean(s) : clean(s).replace(/:/g, ''));

/** Fields → connection string (parseConnection reads it back to the same fields). */
export function fromFields(f: ConnFields): string {
  const cred = f.user || f.password ? `${enc(f.user)}${f.password ? `:${enc(f.password)}` : ''}@` : '';
  const query = (pairs: [string, string | undefined][]) => {
    const q = pairs.filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v!).replace(/%3A/g, ':').replace(/%2F/g, '/')}`);
    return q.length ? `?${q.join('&')}` : '';
  };
  const path = (p: string) => p.trim().split('/').map((s) => encodeURIComponent(s)).join('/');
  if (f.kind === 's3') {
    const s3cred = f.accessKey || f.password ? `${enc(f.accessKey)}${f.password ? `:${enc(f.password)}` : ''}@` : '';
    const prefix = f.path.trim().replace(/^\/+|\/+$/g, '');
    return `s3://${s3cred}${clean(f.bucket)}${prefix ? `/${path(prefix)}` : ''}${query([['region', f.region.trim()], ['endpoint', f.endpoint.trim()], ['path-style', f.pathStyle === undefined ? undefined : f.pathStyle ? '1' : '0']])}`;
  }
  const host = `${cleanHost(f.host)}${/^\d+$/.test(f.port.trim()) ? `:${f.port.trim()}` : ''}`;
  const p = f.path.trim();
  if (f.kind === 'sftp') {
    // "/abs" is absolute; "folder" is inside the login folder (/~/folder); "" = the login folder.
    const where = !p || p === '.' || p === '~' ? '' : p.startsWith('/') ? path(p) : `/~/${path(p.replace(/^~\//, ''))}`;
    return `sftp://${cred}${host}${where}${query([['key', f.key.trim()]])}`;
  }
  // FTP: paths are inside the login folder; "/abs" absolute is written "//abs".
  const where = !p || p === '.' ? '' : `/${path(p)}`;
  return `${f.kind}://${cred}${host}${where}`;
}
