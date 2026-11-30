import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MacroChart } from './MacroChart';

// The donut itself is drawing; what's under test is the text around it.
vi.mock('recharts', () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <>{children}</>;
  return { ResponsiveContainer: Pass, PieChart: Pass, Pie: Pass, Cell: () => null, Tooltip: () => null };
});

const macros = { protein: 30, carbs: 100, fat: 20, goalProtein: null, goalCarbs: null, goalFat: null };

describe('MacroChart', () => {
  // The centre used to show the macros' own kcal (4/4/9 per gram): 700 here, beside a logged 1,045.
  it('shows the calories actually logged in the centre', () => {
    render(<MacroChart {...macros} kcal={1045} />);
    expect(screen.getByText('1045')).toBeTruthy();
    expect(screen.queryByText('700')).toBeNull();
  });

  // Protein read in grams while carbs and fat read as percentages; every row now leads with grams.
  it('reads every macro the same way: grams, then share or goal', () => {
    render(<MacroChart {...macros} goalProtein={120} kcal={1045} />);
    expect(screen.getByText('30g / 120g')).toBeTruthy();
    expect(screen.getByText(/^100g · \d+%$/)).toBeTruthy();
    expect(screen.getByText(/^20g · \d+%$/)).toBeTruthy();
  });
});
