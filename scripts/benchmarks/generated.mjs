// Same host integration using the opt-in helpers.
export function adapt({ Item, Action }, rows, actions, cases) {
  const items = Item.fromMany(rows)
  const results = Action.matchMany(actions, cases)
  return { items, results }
}
