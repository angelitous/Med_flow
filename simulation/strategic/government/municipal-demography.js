import {
  getMunicipalPopulationEIC2025,
  QUERETARO_STATE_REFERENCE
} from "./queretaro-reference.js";

export const MUNICIPAL_POPULATION_SCENARIOS = Object.freeze([
  {
    id: "eic_state_2020_2025_rate_continuation",
    label: "Continuation of INEGI EIC state-level 2020–2025 rate",
    description: "Applies INEGI's 1.7% annual average private-dwelling population growth rate at state level to every municipal baseline as a common sensitivity. This is not a municipality-specific growth estimate or official projection.",
    growthRateFor: () => QUERETARO_STATE_REFERENCE.eic2020To2025AnnualPrivateDwellingsGrowthRate,
    evidenceClass: "observed_state_level_rate_applied_as_sensitivity"
  },
  {
    id: "census_2010_2020_trend_continuation",
    label: "Continuation of 2010–2020 census municipal trend",
    description: "Extrapolates municipality-specific 2010–2020 Census total-population growth rates onto the EIC 2025 private-dwelling baseline; this cross-universe combination is a sensitivity test only, not a strictly comparable growth series or official projection.",
    growthRateFor: municipality => municipality.populationGrowth2010To2020Rate,
    evidenceClass: "derived_from_public_municipal_observations"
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
          basePopulationSourceId: municipality.population2025EstimateSourceId,
          surfaceKm2: municipality.surfaceKm2,
          populationDensity2025PerKm2: municipality.populationDensity2025PerKm2,
          economicRegion: municipality.economicRegion,
          surfaceAreaSourceId: municipality.surfaceAreaSourceId,
          economicRegionSourceId: municipality.economicRegionSourceId
        };
      })
    }))
  }));
}
