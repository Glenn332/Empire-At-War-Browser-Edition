// A number a script puts in mission text, or sets as an event or reward value, becomes the nearest whole number, as in
// the original game: week 2.73 reads 3, and a reward of 1.6 units gives 2.
// A half is added and the rest cut off, so a whole number below zero moves one up (-6 reads -5), there as well.
export const scriptWholeNumber = value => Math.trunc(value + 0.5) || 0;
