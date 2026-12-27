import {
  findUserByEmail,
  createUserWithPassword,
  verifyUserEmail,
  getUserBudgets,
  createBudget,
  deleteBudget,
  setActiveBudget,
  createAccount,
  createGroup,
  createCategory,
  addTransaction,
  openDeposit,
  recordDepositInterest,
  upsertPayee,
  upsertCalorieProfile,
  logMeasurementsBatch,
  logMeal,
  addFavouriteMeal,
  createWeeklyMenu,
  logMenuMeal,
  deleteAllUserWeeklyMenus,
  deleteAllUserFavouriteMeals,
  deleteAllUserMeasurements,
  deleteAllUserMeals,
  deleteAllUserCalorieProfiles,
  deleteAllUserCalorieDayTargets,
  deleteAllUserCalorieDayOverrides,
  applyVacationSetup,
  applyLeaveChanges,
  deleteAllUserVacationData,
  createPortfolio,
  getPositions,
  addSupply,
  upsertTickerPrices,
  createShopList,
  addShopListItems,
  deleteAllUserShopListData,
} from '@my-hub/shared/services';
import {
  AccountTypes,
  ActivityLevels,
  CategoryIcons,
  GoalTypes,
  MealTypes,
  Sexes,
  type DayOfWeek,
  TransactionTypes,
  ShopListKinds,
} from '@my-hub/shared/constants';
import { dateToString, daysBetweenDateStr, shiftDateStr, shiftMonthStr, startOfWeekMonday } from '@my-hub/shared/utils';
import { SANDBOX_USER, SANDBOX_BUDGET_NAME } from '../constants';

/**
 * A deterministic pseudo-random value in [-1, 1] for a given day index. The sandbox must look the
 * same on every run, so the weigh-in noise is generated rather than random.
 */
function dayJitter(index: number): number {
  return Math.sin(index * 12.9898) * 43758.5453 - Math.floor(Math.sin(index * 12.9898) * 43758.5453) - 0.5;
}

// Labour Code art. 111 non-working holidays (Orthodox Easter: 12 Apr 2026, 2 May 2027).
const MD_HOLIDAYS: Record<number, string[]> = {
  2026: [
    '01-01',
    '01-07',
    '01-08',
    '03-08',
    '04-12',
    '04-13',
    '04-20',
    '05-01',
    '05-09',
    '06-01',
    '08-27',
    '08-31',
    '12-25',
  ],
  2027: [
    '01-01',
    '01-07',
    '01-08',
    '03-08',
    '05-01',
    '05-02',
    '05-03',
    '05-09',
    '05-10',
    '06-01',
    '08-27',
    '08-31',
    '12-25',
  ],
};

/**
 * Vacation planner demo data: a Chișinău employee under IT Park, the current calendar-day law plus
 * the 2027 working-day draft, six months of salary with a projected raise, and one taken and one
 * planned leave — enough for every colour, marker and the draft-rules toggle to show up.
 */
async function seedVacationFixtures(userId: string): Promise<void> {
  await deleteAllUserVacationData(userId);
  const thisMonth = new Date().toISOString().slice(0, 7);
  const today = new Date().toISOString().slice(0, 10);

  await applyVacationSetup(userId, {
    profile: {
      country: 'MD',
      region: 'Chisinau',
      employer: 'Sandbox Employer',
      openingBalanceDays: 14,
      openingBalanceDate: `${shiftMonthStr(thisMonth, -6)}-01`,
    },
    ruleSets: {
      upsert: [
        {
          name: 'MD Labour Code (calendar days)',
          country: 'MD',
          validFrom: '2004-01-01',
          leaveUnit: 'calendar',
          annualEntitlementDays: 28,
          rateBasis: 'calendar_day',
          status: 'active',
        },
        {
          name: 'MD 2027 reform (draft)',
          country: 'MD',
          validFrom: '2027-01-01',
          leaveUnit: 'working',
          annualEntitlementDays: 22,
          rateBasis: 'working_day',
          status: 'draft',
        },
      ],
    },
    taxRegimes: { upsert: [{ employer: 'Sandbox Employer', regime: 'it_park', validFrom: '2020-01-01' }] },
    salaries: {
      upsert: [
        ...Array.from({ length: 6 }, (_, i) => ({
          month: shiftMonthStr(thisMonth, i - 6),
          baseMdl: 42000,
          extraMdl: i === 3 ? 6000 : 0,
          kind: 'actual' as const,
        })),
        { month: shiftMonthStr(thisMonth, 3), baseMdl: 46000, kind: 'projected' as const },
      ],
    },
    holidays: {
      upsert: [
        ...Object.entries(MD_HOLIDAYS).flatMap(([year, days]) =>
          days.map(d => ({ date: `${year}-${d}`, country: 'MD', kind: 'holiday' as const, name: 'Public holiday' })),
        ),
        ...[2026, 2027].map(year => ({
          date: `${year}-10-14`,
          country: 'MD',
          region: 'Chisinau',
          kind: 'holiday' as const,
          name: 'Hramul Chișinăului',
        })),
      ],
    },
  });

  await applyLeaveChanges(userId, {
    upsert: [
      { startDate: shiftDateStr(today, -60), endDate: shiftDateStr(today, -54), status: 'taken' },
      { startDate: shiftDateStr(today, 35), endDate: shiftDateStr(today, 41), status: 'planned' },
    ],
  });
}

/**
 * Calorie-tracker demo data: a weight-loss goal roughly ten weeks in, with a daily weigh-in
 * history, six weeks of meals and a few pinned favourites.
 *
 * The weigh-ins are deliberately noisy around a clean underlying trend, including one heavy
 * weekend, because that is the case the Progress page exists to read correctly — a smooth series
 * would make the trend line and the raw line indistinguishable and prove nothing.
 */
/** A default "Groceries" list across several product groups (one item bought) and a chores list. */
async function seedListsFixtures(userId: string): Promise<void> {
  await deleteAllUserShopListData(userId);
  await createShopList(userId, {
    name: 'Groceries',
    description: 'Food, drinks and household consumables from supermarkets.',
    kind: ShopListKinds.Shopping,
    makeDefault: true,
  });
  await createShopList(userId, { name: 'Home jobs', description: 'Chores and repairs', kind: ShopListKinds.Tasks });
  await addShopListItems(userId, {
    list: 'Groceries',
    items: [
      { text: 'Milk', quantity: '2 L', productGroup: 'dairy' },
      { text: 'Cheese', productGroup: 'dairy' },
      { text: 'Tomatoes', quantity: '1 kg', productGroup: 'fruit-veg' },
      { text: 'Beer', quantity: '6', productGroup: 'alcohol' },
      { text: 'Dish soap', productGroup: 'household' },
      { text: 'AA batteries', note: 'for the kitchen clock' },
    ],
  });
  await addShopListItems(userId, {
    list: 'Home jobs',
    items: [{ text: 'Fix the bathroom tap' }, { text: 'Change the hall bulb' }],
  });
}

async function seedCaloriesFixtures(userId: string): Promise<void> {
  // Rebuilt from scratch each run, matching how the budget above is dropped and recreated —
  // otherwise repeated `pnpm ui:sandbox` runs would stack duplicate weigh-ins on the same dates.
  await deleteAllUserMeals(userId);
  await deleteAllUserFavouriteMeals(userId);
  await deleteAllUserWeeklyMenus(userId);
  await deleteAllUserMeasurements(userId);
  await deleteAllUserCalorieProfiles(userId);
  await deleteAllUserCalorieDayTargets(userId);
  await deleteAllUserCalorieDayOverrides(userId);

  // Local date, not UTC: the Hub judges "today" in local time, and a UTC date seeds tomorrow's
  // meals for anyone east of Greenwich after midnight.
  const today = dateToString(new Date());
  const days = 80;
  const startDate = shiftDateStr(today, -(days - 1));

  const startWeight = 98;
  const trendPerDay = -0.75 / 7; // the goal rate, which the data roughly but imperfectly follows

  const weighIns = Array.from({ length: days }, (_, i) => {
    // Actual loss runs a little slower than the goal — the demo should not look like a solved
    // problem — and one weekend two weeks ago spikes on water.
    const underlying = startWeight + trendPerDay * 0.85 * i;
    const daysAgo = days - 1 - i;
    const badWeekend = daysAgo >= 12 && daysAgo <= 14 ? 1.1 : 0;
    return {
      typeKey: 'weight' as const,
      date: shiftDateStr(startDate, i),
      value: parseFloat((underlying + dayJitter(i) * 1.2 + badWeekend).toFixed(1)),
      daysAgo,
    };
  })
    // A four-week stretch with nothing logged — a holiday, or just falling off the scale. Real
    // histories have these, and they are what the charts have to render honestly: on a time axis
    // the gap is visibly a gap, and widening the range into it says so rather than looking broken.
    //
    // Placed to straddle the 4W/8W boundary on purpose: 4W lands entirely after it, 8W opens
    // inside it, so switching between them is the case that used to look like a dead control.
    .filter(w => w.daysAgo < 29 || w.daysAgo > 56)
    .map(({ daysAgo: _daysAgo, ...w }) => w);

  await logMeasurementsBatch(userId, weighIns, 'hub');
  await logMeasurementsBatch(
    userId,
    [
      { typeKey: 'height', value: 181, date: startDate },
      { typeKey: 'body_fat', value: 24.5, date: shiftDateStr(today, -30) },
      { typeKey: 'waist', value: 96, date: shiftDateStr(today, -30) },
      { typeKey: 'body_fat', value: 22.8, date: today },
      { typeKey: 'waist', value: 92, date: today },
    ],
    'hub',
  );

  // The goal baseline is stamped explicitly so the projection is anchored where the run actually
  // began, rather than being inferred from the oldest weigh-in on hand.
  await upsertCalorieProfile(userId, {
    birthDate: '1990-05-14',
    sex: Sexes.Male,
    heightCm: 181,
    activityLevel: ActivityLevels.ModeratelyActive,
    goalType: GoalTypes.WeightLoss,
    goalWeeklyRateKg: 0.75,
    goalStartDate: weighIns[0]!.date,
    goalStartWeightKg: weighIns[0]!.value,
    // Roughly two thirds of the way in, so the journey bar and the finish-date estimate both have
    // something to show without the goal being nearly done.
    goalTargetWeightKg: Math.round((weighIns[0]!.value - 9.5) * 10) / 10,
    // A floor and a protein goal, so Progress can show "under minimum" days and the protein tile.
    goalMinCalories: 1600,
    goalProtein: 140,
    gymDays: [0, 2, 4],
    gymTime: 'evening',
  });

  const menu = [
    { mealType: MealTypes.Breakfast, description: 'Greek yoghurt, berries, honey', kcal: 420, p: 32, c: 48, f: 11 },
    { mealType: MealTypes.Lunch, description: 'Chicken, rice and roasted veg', kcal: 680, p: 52, c: 74, f: 18 },
    { mealType: MealTypes.Dinner, description: 'Salmon with potatoes and greens', kcal: 620, p: 44, c: 46, f: 27 },
    { mealType: MealTypes.Snack, description: 'Protein shake and an apple', kcal: 280, p: 26, c: 32, f: 4 },
  ];

  // Six weeks so the Progress month grid is filled and the previous month has history too. Each
  // day gets a scale on the menu above, chosen so every status shows up: mostly on target, a few
  // heavy days over the ceiling, a couple of light ones under the floor, and two days with nothing
  // logged. The last five finished days are on target, so the streak card has a streak to show.
  const dayScale = (daysAgo: number): number | null => {
    if (daysAgo === 9 || daysAgo === 23) return null; // forgot to log
    if (daysAgo <= 5) return 0.95;
    if (daysAgo % 7 === 6) return 1.4; // a heavy weekend day
    if (daysAgo % 11 === 0) return 0.55; // a light, skipped-meal day
    return [0.9, 0.97, 1.02, 0.93][daysAgo % 4]!;
  };

  // This week has a weekly menu of the same four dishes, so the next-meal card and the day's planned
  // meals have something to show. Like any menu made mid-week, it only plans today onwards (R-02:
  // a past day's plan is read-only), so the days before are plain journal entries. Today's meals so
  // far are logged through the menu, which also marks each slot as eaten.
  const weekStart = dateToString(startOfWeekMonday(new Date()));
  const { menuId } = await createWeeklyMenu({
    userId,
    weekStart,
    title: 'Sandbox week',
    meals: Array.from({ length: 7 }, (_, day) =>
      menu.map(meal => ({
        dayOfWeek: day as DayOfWeek,
        mealType: meal.mealType,
        description: meal.description,
        kcal: meal.kcal,
        protein: meal.p,
        carbs: meal.c,
        fat: meal.f,
      })),
    ).flat(),
  });

  for (let daysAgo = 41; daysAgo >= 0; daysAgo--) {
    const date = shiftDateStr(today, -daysAgo);
    const scale = dayScale(daysAgo);
    if (scale === null) continue;
    for (const [index, meal] of menu.entries()) {
      // The last day is still in progress — dinner and the snack have not happened yet.
      if (daysAgo === 0 && index >= 2) continue;
      if (date === today) {
        await logMenuMeal(userId, menuId, daysBetweenDateStr(weekStart, date) as DayOfWeek, meal.mealType, date, {
          description: meal.description,
          kcal: Math.round(meal.kcal * scale),
          protein: Math.round(meal.p * scale),
          carbs: Math.round(meal.c * scale),
          fat: Math.round(meal.f * scale),
        });
        continue;
      }
      await logMeal({
        userId,
        mealId: `sandbox-${date}-${meal.mealType}`,
        date,
        mealType: meal.mealType,
        description: meal.description,
        kcal: Math.round(meal.kcal * scale),
        protein: Math.round(meal.p * scale),
        carbs: Math.round(meal.c * scale),
        fat: Math.round(meal.f * scale),
      });
    }
  }

  // Pinned favourites lead the add-meal quick-pick row: one already eaten (so it is deduplicated
  // out of the recent list) and one never logged (so only pinning puts it there).
  await addFavouriteMeal(userId, {
    description: 'Protein shake and an apple',
    mealType: MealTypes.Snack,
    kcal: 280,
    protein: 26,
    carbs: 32,
    fat: 4,
  });
  await addFavouriteMeal(userId, {
    description: 'Overnight oats with peanut butter',
    mealType: MealTypes.Breakfast,
    kcal: 510,
    protein: 24,
    carbs: 62,
    fat: 18,
  });
}

/**
 * Demo data for the local UI sandbox (`pnpm ui:sandbox`) — enough finance history that every
 * Cashflow, Reporting and Accounts view has something to render, plus a calorie profile with a
 * weight-loss goal in progress so the Calories tabs are populated too. This is NOT an E2E fixture:
 * tests must not assert against it, so the numbers here are free to change.
 *
 * Idempotent: the sandbox budget is dropped and rebuilt on every run.
 *
 * @param monthsOfHistory How many months back to generate, current month inclusive. Spanning more
 *   than 12 gives the Cashflow page's year carousel a previous year to page into.
 */
// Made-up price-cache keys, so the sandbox never mixes with (or fetches) real tickers' prices.
const DEMO_ETFS = [
  { symbol: 'US500', name: 'Demo S&P 500', yahooSymbol: 'SANDBOX-US500', start: 14.4, drift: 0.0009, target: 70 },
  { symbol: 'XUS', name: 'Demo World ex USA', yahooSymbol: 'SANDBOX-XUS', start: 34.5, drift: 0.0006, target: 20 },
  { symbol: 'NDX', name: 'Demo Nasdaq 100', yahooSymbol: 'SANDBOX-NDX', start: 1250, drift: 0.0008, target: 10 },
] as const;

/**
 * An ETF portfolio with a year of roughly monthly supplies and a deterministic daily price cache, so the
 * portfolio page has positions, profit and charts without any price fetch.
 */
async function seedPortfolioFixtures(userId: string, budgetId: number): Promise<void> {
  const monthlyContribution = 1000;
  const today = dateToString(new Date());
  const firstDate = shiftDateStr(today, -340);
  const days = daysBetweenDateStr(firstDate, today);
  const priceOn = (etfIndex: number, day: number) => {
    const etf = DEMO_ETFS[etfIndex]!;
    const wave = 0.05 * Math.sin(day / 37 + etfIndex) + 0.02 * dayJitter(day * 3 + etfIndex);
    return Math.round(etf.start * (1 + etf.drift * day + wave) * 10000) / 10000;
  };

  await upsertTickerPrices(
    DEMO_ETFS.flatMap((etf, i) =>
      Array.from({ length: days + 1 }, (_, day) => ({
        symbol: etf.yahooSymbol,
        date: shiftDateStr(firstDate, day),
        close: priceOn(i, day),
        currency: 'EUR' as const,
        source: 'yahoo' as const,
      })),
    ),
  );

  const portfolio = await createPortfolio(
    userId,
    budgetId,
    {
      name: 'ETF Portfolio',
      plannedMonthlyContribution: monthlyContribution,
      targetAmount: 1_000_000,
      expectedAnnualReturnPct: 8.5,
      pessimisticAnnualReturnPct: 5,
      optimisticAnnualReturnPct: 12,
    },
    DEMO_ETFS.map(etf => ({
      symbol: etf.symbol,
      name: etf.name,
      yahooSymbol: etf.yahooSymbol,
      targetAllocationPct: etf.target,
    })),
  );
  const positions = await getPositions(userId, budgetId, portfolio.id);

  // ~Monthly buys with an uneven rhythm (one double month, one skipped), like real DCA.
  const buyDays = [0, 19, 56, 84, 118, 152, 162, 217, 245, 248, 325];
  for (const day of buyDays.filter(d => d <= days)) {
    const amount = day === 248 ? monthlyContribution * 1.5 : monthlyContribution;
    const fee = day === 248 ? 0 : 3;
    const lines = positions.map((position, i) => {
      const price = priceOn(i, day);
      const units =
        i === 2
          ? Math.round(((amount * DEMO_ETFS[i]!.target) / 100 / price) * 10000) / 10000
          : Math.floor((amount * DEMO_ETFS[i]!.target) / 100 / price);
      return { positionId: position.id, units, pricePerUnit: price, fee };
    });
    const spent = lines.reduce((sum, l) => sum + l.units * l.pricePerUnit + l.fee, 0);
    await addSupply(userId, budgetId, portfolio.id, {
      date: shiftDateStr(firstDate, day),
      totalAmount: Math.round(Math.max(spent, amount) * 100) / 100,
      lines,
    });
  }
}

export async function seedSandboxFixtures(monthsOfHistory = 21): Promise<{ budgetId: number }> {
  let user = await findUserByEmail(SANDBOX_USER.email);
  if (!user) {
    user = await createUserWithPassword(SANDBOX_USER.email, SANDBOX_USER.password, SANDBOX_USER.name);
  }
  if (!user.emailVerified) await verifyUserEmail(user.id);

  for (const existing of await getUserBudgets(user.id)) {
    if (existing.name === SANDBOX_BUDGET_NAME) await deleteBudget(user.id, existing.id);
  }

  const budget = await createBudget(user.id, { name: SANDBOX_BUDGET_NAME, defaultCurrency: 'EUR' });
  await setActiveBudget(user.id, budget.id);

  const current = await createAccount(user.id, budget.id, {
    name: 'Revolut Current',
    type: AccountTypes.Bank,
    currency: 'EUR',
    balance: 0,
    details: {
      type: AccountTypes.Bank,
      bankName: 'Revolut',
      cardLastFour: '1234,LT000000000000000001',
    },
  });
  const savings = await createAccount(user.id, budget.id, {
    name: 'Savings Pot',
    type: AccountTypes.Goal,
    currency: 'EUR',
    balance: 0,
    details: { type: AccountTypes.Goal, targetAmount: 20000 },
  });
  const card = await createAccount(user.id, budget.id, {
    name: 'Amex Gold',
    type: AccountTypes.CreditCard,
    currency: 'EUR',
    balance: 0,
    details: { type: AccountTypes.CreditCard, creditLimit: 5000, statementDay: 15 },
  });
  // Deliberately left without transactions — proves views that hide idle accounts actually do.
  await createAccount(user.id, budget.id, {
    name: 'Old Cash Box',
    type: AccountTypes.Cash,
    currency: 'EUR',
    balance: 0,
  });

  const essentials = await createGroup(user.id, budget.id, { name: 'Essentials' });
  const lifestyle = await createGroup(user.id, budget.id, { name: 'Lifestyle' });

  const groceries = await createCategory(user.id, budget.id, {
    name: 'Groceries',
    icon: CategoryIcons.ShoppingCart,
    color: '#34d399',
    monthlyTarget: 500,
    groupId: essentials.id,
  });
  const transport = await createCategory(user.id, budget.id, {
    name: 'Transport',
    icon: CategoryIcons.Fuel,
    color: '#60a5fa',
    monthlyTarget: 180,
    groupId: essentials.id,
  });
  const dining = await createCategory(user.id, budget.id, {
    name: 'Dining',
    icon: CategoryIcons.UtensilsCrossed,
    color: '#f472b6',
    monthlyTarget: 250,
    groupId: lifestyle.id,
  });

  const lidl = await upsertPayee(user.id, budget.id, 'Lidl');
  const shell = await upsertPayee(user.id, budget.id, 'Shell');

  const thisMonth = new Date().toISOString().slice(0, 7);

  for (let back = monthsOfHistory - 1; back >= 0; back--) {
    const month = shiftMonthStr(thisMonth, -back);
    // A slow upward drift, so charts and month-over-month deltas are not flat.
    const drift = (monthsOfHistory - 1 - back) * 37;

    await addTransaction(user.id, budget.id, {
      accountId: current.id,
      type: TransactionTypes.Income,
      amount: 4200 + drift,
      date: `${month}-02`,
      notes: 'Salary',
    });
    await addTransaction(user.id, budget.id, {
      accountId: current.id,
      type: TransactionTypes.Expense,
      amount: 430 + drift,
      date: `${month}-06`,
      categoryId: groceries.id,
      payeeId: lidl.id,
    });
    await addTransaction(user.id, budget.id, {
      accountId: card.id,
      type: TransactionTypes.Expense,
      amount: 180 + drift / 2,
      date: `${month}-11`,
      categoryId: dining.id,
    });
    await addTransaction(user.id, budget.id, {
      accountId: current.id,
      type: TransactionTypes.Expense,
      amount: 140,
      date: `${month}-14`,
      categoryId: transport.id,
      payeeId: shell.id,
    });
    await addTransaction(user.id, budget.id, {
      accountId: current.id,
      type: TransactionTypes.Transfer,
      amount: 900,
      date: `${month}-20`,
      toAccountId: savings.id,
      notes: 'Monthly saving',
    });
    await addTransaction(user.id, budget.id, {
      accountId: current.id,
      type: TransactionTypes.Transfer,
      amount: 180 + drift / 2,
      date: `${month}-25`,
      toAccountId: card.id,
      notes: 'Card repayment',
    });
  }

  // One withdrawal back out of savings, so at least one account-month is net negative.
  await addTransaction(user.id, budget.id, {
    accountId: savings.id,
    type: TransactionTypes.Transfer,
    amount: 2500,
    date: `${shiftMonthStr(thisMonth, -2)}-18`,
    toAccountId: current.id,
    notes: 'Holiday withdrawal',
  });

  // A foreign-currency wallet funded by a cross-currency transfer: each leg in its own account's
  // currency (460 EUR sent, 500 USD received). The reporting value is the EUR leg, so no FX lookup.
  const usdCash = await createAccount(user.id, budget.id, {
    name: 'USD Cash',
    type: AccountTypes.Cash,
    currency: 'USD',
    balance: 0,
  });
  await addTransaction(user.id, budget.id, {
    accountId: current.id,
    type: TransactionTypes.Transfer,
    amount: 460,
    toAmount: 500,
    date: `${thisMonth}-03`,
    toAccountId: usdCash.id,
    notes: 'Bought USD',
  });

  // A 12-month term deposit opened two months ago, funded from the current account, with its
  // first payout already received (the second is due, so "Log interest" has something to suggest).
  const depositStart = `${shiftMonthStr(thisMonth, -2)}-05`;
  const { account: termDeposit } = await openDeposit(user.id, budget.id, {
    name: 'Term Deposit 4%',
    currency: 'EUR',
    sourceAccountId: current.id,
    details: {
      institution: 'Demo Bank',
      productName: 'Fixed 12M',
      instrument: 'bank_deposit',
      principal: 5000,
      interestRate: 4,
      rateType: 'fixed',
      startDate: depositStart,
      termMonths: 12,
      payout: 'monthly',
      payoutAccountId: current.id,
      taxRate: 6,
    },
  });
  await recordDepositInterest(user.id, budget.id, termDeposit.id, { date: `${shiftMonthStr(thisMonth, -1)}-05` });

  await seedPortfolioFixtures(user.id, budget.id);
  // Before Calories: the weekly menu's groceries go on the default list made here.
  await seedListsFixtures(user.id);
  await seedCaloriesFixtures(user.id);
  await seedVacationFixtures(user.id);

  return { budgetId: budget.id };
}
