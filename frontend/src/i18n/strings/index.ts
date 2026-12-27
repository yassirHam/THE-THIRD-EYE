import type { Entry } from '../index'
import { SITE } from './site.ts'
import { STORY } from './story.ts'
import { METHODS } from './methods.ts'
import { GUIDED } from './guided.ts'

export const STRINGS: Entry[] = [...SITE, ...STORY, ...METHODS, ...GUIDED]
