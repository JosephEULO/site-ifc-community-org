/** indiemdb_connector's manifest: off, under the IndieMDb site switch, open to everyone, its one table in its block. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('indiemdb_connector manifest', () => {
  it('starts off, folds under app_indiemdb and names its table and block', () => {
    expect(manifest.defaultOn).toBe(false);
    expect([manifest.kind, manifest.parent, manifest.group]).toEqual(['module', 'app_indiemdb', 'staff']);
    expect(manifest.level).toEqual({ min: 'community', below: 'locked' });
    expect(manifest.tables).toEqual(['indiemdb_connector_signin_codes']);
    expect(manifest.migrations.block).toEqual([440, 449]);
  });
});
