import {hold} from './crk_runtime.js'
export const $batch={sample:{prepare(){},prepareJSON(text){const value=hold(JSON.parse(text));return ()=>value}}}
