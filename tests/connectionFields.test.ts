import { describe, expect, test } from 'vitest';
import { blankFields, fieldsKind, fromFields, toFields, type ConnFields } from '../src/lib/connectionFields';
import { MASK, parseConnection } from '../server/targets/connection';

const f = (p: Partial<ConnFields> & { kind: ConnFields['kind'] }): ConnFields => ({ ...blankFields(p.kind), ...p });

describe('publish target fields ↔ connection string', () => {
  test('fields survive the round trip through the string, awkward characters included', () => {
    const cases: ConnFields[] = [
      f({ kind: 'sftp', host: 'example.com', port: '2222', user: 'deploy', password: 'p@ss:w/rd?#%', path: '/var/www/example.com' }),
      f({ kind: 'sftp', host: 'example.com', user: 'me', path: 'public_html', key: '~/.ssh/deploy key' }),
      f({ kind: 'sftp', host: 'example.com', user: 'me' }),
      f({ kind: 'sftp', host: '[2001:db8::1]', port: '22', user: 'me', path: '/srv/my site' }),
      f({ kind: 'ftps', host: 'ftp.example.com', user: 'u@example.com', password: 'secret', path: 'public_html/site' }),
      f({ kind: 'ftp', host: 'ftp.example.com', port: '2121', user: 'u', password: 'x', path: '/absolute/www' }),
      f({ kind: 's3', bucket: 'my-bucket', path: 'site/v1', accessKey: 'AKIA123', password: 'abc/def+ghi', region: 'eu-central-1' }),
      f({ kind: 's3', bucket: 'b', accessKey: 'k', password: 's', region: 'auto', endpoint: 'https://acc.r2.cloudflarestorage.com', pathStyle: true }),
    ];
    for (const c of cases) expect(toFields(fromFields(c)), fromFields(c)).toEqual(c);
  });

  test('the fields mean what the string means', () => {
    expect(parseConnection(fromFields(f({ kind: 'sftp', host: 'h', user: 'u', password: 'p', path: 'public_html' })))).toMatchObject({ type: 'sftp', host: 'h', user: 'u', password: 'p', path: 'public_html' });
    expect(parseConnection(fromFields(f({ kind: 'sftp', host: 'h', user: 'u' })))).toMatchObject({ path: '.' });
    expect(parseConnection(fromFields(f({ kind: 'ftp', host: 'h', user: 'u', path: '/abs' })))).toMatchObject({ type: 'ftp', secure: false, path: '/abs' });
    expect(parseConnection(fromFields(f({ kind: 'ftps', host: 'h', user: 'u', path: 'www' })))).toMatchObject({ secure: true, path: 'www' });
  });

  test('strings typed in the old way read into fields and back unchanged in meaning', () => {
    for (const s of [
      'sftp://user:password@example.com/var/www/example.com',
      'sftp://user@example.com/~/public_html?key=~/.ssh/deploy_key',
      'sftp://user@example.com:2222',
      'ftps://user:p@ss@ftp.example.com/public_html',
      'ftp://user:pw@ftp.example.com//srv/www',
      's3://ACCESS:SE/CRET@my-bucket/site?region=eu-central-1',
      's3://K:S@b?endpoint=https://x.r2.cloudflarestorage.com&path-style=1',
    ]) {
      expect(parseConnection(fromFields(toFields(s)!)), s).toEqual(parseConnection(s));
    }
  });

  test('a saved secret (MASK) stays MASK, so the server keeps the stored one', () => {
    const s = fromFields(f({ kind: 'sftp', host: 'h', user: 'u', password: MASK, path: '/www' }));
    expect(parseConnection(s).password).toBe(MASK);
    expect(parseConnection(fromFields(f({ kind: 's3', bucket: 'b', accessKey: 'k', password: MASK }))).secretAccessKey).toBe(MASK);
  });

  test('only SFTP, FTP(S) and S3 have a fields form; host and port keep their delimiters out', () => {
    for (const s of ['prepress://x', 'cfpages://a/b', 'github://o/r', '~/Sites/x', '']) expect(fieldsKind(s)).toBeNull();
    expect(fieldsKind('ssh://u@h/x')).toBe('sftp');
    expect(toFields('sftp://u@h:notaport/x')).toBeNull();
    expect(parseConnection(fromFields(f({ kind: 'sftp', host: ' evil.com/x@y ', port: '22a' })))).toMatchObject({ host: 'evil.comxy' });
  });
});
