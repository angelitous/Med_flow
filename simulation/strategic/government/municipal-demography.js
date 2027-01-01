import { getMunicipalPopulationEIC2025 } from "./queretaro-reference.js";

export const MUNICIPAL_POPULATION_SCENARIOS = Object.freeze([
  {
    id: "eic_2020_2025_trend_continuation",
    label: "Continuation of EIC 2020–2025 municipal trend",
    description: "Annualizes the difference between the 2020 census and 2025 EIC municipal estimate, then extends that rate as a sensitivity test; it is not an official projection.",
    growthRateFor: municipality => municipality.populationGrowth2020To2025Rate,
    evidenceClass: "derived_rate_from_public_observations"
  },
  {
    id: "census_2010_2020_trend_continuation",
    label: "Continuation of 2010–2020 census trend",
    description: "Extends each municipality's observed 2010–2020 annual average growth rate as a sensitivity test; it is not an official projection.",
    growthRateFor: municipality => municipality.populationGrowth2010To2020Rate,
    evidenceClass: "derived_rate_from_public_observations"
  },
  {
    id: "uniform_moderate_growth",
    label: "Uniform moderate growth",
    description: "Applies a common 1.0% annual rate to all municipalities; this is an illustrative assumption.",
    growthRateFor: () => 0.01,
    evidenceClass: "synthetic_assumption"
  },
  {
    id: "spatial_concentration_stress",
    label: "Spatial concentration stress",
    description: "Applies 2.2% to large-population nodes, 1.2% to regional nodes and 0.4% to small-population nodes; these are synthetic scenario deltas, not forecasts.",
    growthRateFor: municipality => municipality.population2025Estimate >= 200000
      ? 0.022
      : municipality.population2025Estimate >= 60000 ? 0.012 : 0.004,
    evidenceClass: "synthetic_assumption"
  }
]);

export function projectQueretaroMunicipalPopulation({ baseYear = 2025, horizonYears = 21 } = {}) {
  if (!Number.isInteger(baseYear) || baseYear < 2000 || baseYear > 2200) {
    throw new RangeError("baseYear must be an integer between 2000 and 2200");
  }
  if (!Number.isInteger(horizonYears) || horizonYears < 1 || horizonYears > 25) {
    throw new RangeError("horizonYears must be an integer between 1 and 25");
  }
  const municipalities = getMunicipalPopulationEIC2025();
  return MUNICIPAL_POPULATION_SCENARIOS.map(scenario => ({
    id: scenario.id,
    label: scenario.label,
    description: scenario.description,
    evidenceClass: scenario.evidenceClass,
    years: Array.from({ length: horizonYears }, (_, yearOffset) => ({
      year: baseYear + yearOffset,
      municipalities: municipalities.map(municipality => {
        const annualGrowthRate = scenario.growthRateFor(municipality);
        return {
          code: municipality.code,
          name: municipality.name,
          population: municipality.population2025Estimate * Math.pow(1 + annualGrowthRate, yearOffset),
          annualGrowthRate,
          basePopulation: municipality.population2025Estimate,
          basePopulationType: municipality.population2025EstimateType,
          basePopulationSourceId: municipality.population2025EstimateSourceId
        };
      })
    }))
  }));
}
