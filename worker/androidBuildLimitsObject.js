// Unused stub. The App Publisher (Android builds) was removed, but its counter
// class was already deployed (wrangler.jsonc, migration v10). The Worker has to
// keep exporting it: dropping it needs a deleted_classes migration, which
// permanently erases the data stored in it.
import { DurableObject } from 'cloudflare:workers';

export class AndroidBuildLimits extends DurableObject {}
