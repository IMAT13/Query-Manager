import { Reactivity } from "./reactivityInterface";

export class VueReactivity extends Reactivity {
  create(initialState) {
    return reactive(initialState);
  }
  set(reactiveObject, newState) {
    Object.assign(reactiveObject, newState);
  }
  get(reactiveObject) {
    return toRefs(reactiveObject);
  }
}
