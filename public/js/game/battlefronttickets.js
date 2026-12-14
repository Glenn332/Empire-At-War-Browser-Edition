export const ticketLimit = 50000;

// Keep each original setting reachable with the arrows and reserve the upper
// part of the track for longer matches.
function ticketSteps(minimum, ranges) {
  const values = [minimum];
  for (const [limit, increment] of ranges) {
    while (values.at(-1) < limit) values.push(values.at(-1) + increment);
  }
  return values;
}

export const landTickets = ticketSteps(50, [[500, 10], [2000, 50], [5000, 250], [ticketLimit, 1000]]);
export const spaceTickets = ticketSteps(100, [[4000, 50], [10000, 500], [ticketLimit, 1000]]);

export function ticketPosition(values, current) {
  const index = values.findIndex(value => value >= current);
  if (index < 0) return values.length - 1;
  return index && current - values[index - 1] < values[index] - current ? index - 1 : index;
}
