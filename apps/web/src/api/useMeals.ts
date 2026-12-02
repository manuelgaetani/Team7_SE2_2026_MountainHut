import { useQuery } from '@tanstack/react-query';
import { fetchMeals, type MealsQuery } from './meals.ts';

// The meals of a day with only the dishes that suit the filter. While a new filter of the same day
// loads, the previous menu stays on screen; a new day shows the loading text instead.
export function useMeals(query: MealsQuery) {
  return useQuery({
    queryKey: ['meals', query.date, query.exclude.join(','), query.diet] as const,
    queryFn: () => fetchMeals(query),
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === query.date ? previous : undefined,
  });
}
