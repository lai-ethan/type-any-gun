// Every knowledge data file, in load order (core first: its categories are the parents).
import * as core from './core';
import * as animals from './animals';
import * as food from './food';
import * as body from './body';
import * as objects from './objects';
import * as play from './play';
import * as verbs from './verbs';
import * as adjs from './adjs';

export interface DataSections { NOUNS?: string; VERBS?: string; ADJS?: string; HEADS?: string }
export interface DataFile { file: string; sections: DataSections }

export const DATA_FILES: readonly DataFile[] = [
  { file: 'core', sections: core },
  { file: 'animals', sections: animals },
  { file: 'food', sections: food },
  { file: 'body', sections: body },
  { file: 'objects', sections: objects },
  { file: 'play', sections: play },
  { file: 'verbs', sections: verbs },
  { file: 'adjs', sections: adjs },
];
