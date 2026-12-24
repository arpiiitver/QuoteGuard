import { LocalModels } from './models.js';

await new LocalModels().embedQuery('warm up');
console.log('Embedding model ready');
