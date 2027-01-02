/**
 * Public-evidence priors for the Querétaro prototype.
 *
 * Citizen consultation weights are priority shares from the state planning
 * document, not visit shares, disease prevalence, utilization rates or demand
 * multipliers. Comparator-state access-gap indicators are contextual signals
 * only and must never be multiplied into modeled service volumes.
 */

export const QUERETARO_CITIZEN_PRIORITY_REFERENCE = Object.freeze({
  sourceId: "QRO_PED_2021_2027_CITIZEN_CONSULTATION",
  sourceUrl: "https://implanqueretaro.gob.mx/ciet/PDFs/normateca/desarrollo/Plan-Estatal-de-Desarrollo-2021-2027.pdf",
  sourceDocument: "Plan Estatal de Desarrollo Querétaro 2021–2027",
  sourcePeriod: "2021-2027",
  sourceSections: ["Foros y Consulta Ciudadana", "Eje rector de salud y bienestar"],
  consultationScope: "Integrated state-plan consultation; the overall participation figure is not a health-only sample.",
  overallConsultationParticipation: "more_than_50000_people_across_the_state_planning_process",
  healthPriorityTopicCount: 12,
  interpretation: "Published shares summarize the health-priority synthesis. They express salience in the planning process, not the distribution of patients or service utilization.",
  priorities: Object.freeze([
    Object.freeze({
      id: "health_and_wellbeing",
      label: "Salud y Bienestar",
      priorityWeight: 0.62,
      priorityWeightPct: 62,
      serviceDomains: Object.freeze([
        "primary_care",
        "nutrition",
        "physical_therapy",
        "psychological_care",
        "health_promotion_and_prevention",
        "infrastructure",
        "medical_supplies",
        "equipment"
      ]),
      proposalEvidence: "Interdisciplinary health-service proposals for each municipality, including medical, nutrition, physical-therapy and psychological services, with infrastructure, supplies and equipment.",
      modelingUse: "Priority allocation and service-domain coverage scenarios only; service volumes require DGIS/SINBA or authorized institutional observations."
    }),
    Object.freeze({
      id: "addiction_prevention",
      label: "Prevención de las adicciones",
      priorityWeight: 0.14,
      priorityWeightPct: 14,
      targetAgeMin: 12,
      targetAgeMax: 29,
      serviceDomains: Object.freeze([
        "youth_prevention",
        "psychological_care",
        "addiction_treatment_referral",
        "municipal_coordination"
      ]),
      proposalEvidence: "Prevention campaigns and psychological care for young people aged 12–29, with treatment and municipal coordination.",
      modelingUse: "Age-targeted prevention and referral scenario; do not infer incidence, prevalence or expected treatment counts from the priority share."
    }),
    Object.freeze({
      id: "other_health_topics",
      label: "Otros",
      priorityWeight: 0.24,
      priorityWeightPct: 24,
      serviceDomains: Object.freeze([]),
      proposalEvidence: "Residual category in the published health-priority distribution.",
      modelingUse: "Preserved as an explicitly unclassified share until the underlying topic-level records are obtained; no speculative subtopic allocation."
    })
  ]),
  evidenceBoundary: Object.freeze({
    priorityWeightsAreUtilizationRates: false,
    priorityWeightsAreDiseasePrevalence: false,
    priorityWeightsAreServiceDemandMultipliers: false,
    municipalCoverageProposalIsObservedCoverage: false,
    ageBandIsEpidemiologicalIncidence: false,
    requiresLocalDemandCalibration: true
  })
});

export const MEXICO_SYNTHETIC_STATE_COMPARATORS = Object.freeze([
  Object.freeze({
    stateCode: "22",
    stateName: "Querétaro",
    role: "target_state",
    populationPrivateDwellings2025: 2599947,
    annualPopulationGrowth2020To2025Pct: 1.7,
    healthAccessDeprivation2024Pct: 24.1,
    evidence: Object.freeze({
      populationSourceId: "INEGI_EIC_2025_QRO",
      populationSourceUrl: "https://www.inegi.org.mx/contenidos/saladeprensa/boletines/2026/ei/EIC2025-def_QRO.pdf",
      growthSourceId: "INEGI_EIC_2025_ENTITY_GROWTH",
      accessGapSourceId: "INEGI_MULTIDIMENSIONAL_POVERTY_2024_HEALTH_ACCESS",
      accessGapSourceUrl: "https://www.inegi.org.mx/contenidos/saladeprensa/boletines/2025/pm/pm2025_RR_08.pdf"
    }),
    archetype: "target_state_calibration",
    stressDimensions: Object.freeze(["18_municipality_coverage", "population_growth", "citizen_priority_alignment"]),
    citizenDemandEvidence: Object.freeze({
      sourceId: "QRO_PED_2021_2027_CITIZEN_CONSULTATION",
      sourceClass: "state_plan_citizen_health_priority_synthesis",
      healthOnlyResponseCountPublished: false,
      signals: Object.freeze([
        "interdisciplinary_municipal_services_medical_nutrition_physical_therapy_psychology",
        "infrastructure_equipment_and_medical_supply_needs",
        "youth_addiction_prevention_and_psychological_care_ages_12_to_29",
        "municipal_treatment_and_referral_coordination"
      ])
    })
  }),
  Object.freeze({
    stateCode: "24",
    stateName: "San Luis Potosí",
    role: "regional_network_comparator",
    populationPrivateDwellings2025: 2882533,
    annualPopulationGrowth2020To2025Pct: 0.4,
    healthAccessDeprivation2024Pct: 33.4,
    evidence: Object.freeze({
      populationSourceId: "INEGI_EIC_2025_ENTITY",
      growthSourceId: "INEGI_EIC_2025_ENTITY_GROWTH",
      accessGapSourceId: "INEGI_MULTIDIMENSIONAL_POVERTY_2024_HEALTH_ACCESS",
      planSourceId: "SLP_PED_2021_2027",
      planSourceUrl: "https://slp.gob.mx/secult/pdf/220408-PED-2021-2027-Completo.pdf"
    }),
    archetype: "regional_network_and_telehealth_stress",
    stressDimensions: Object.freeze(["regional_service_distribution", "referral_and_transport", "telehealth_continuity", "regional_workforce"]),
    citizenDemandEvidence: Object.freeze({
      sourceId: "SLP_PED_2021_2027_CITIZEN_CONSULTATION_AND_HEALTH_STRATEGY",
      sourceClass: "citizen_consultation_process_plus_state_health_strategy",
      consultationContext: "The state reports 7,356 direct consultation statements overall, 1,587 proposals in five regional forums, and more than 70,000 consultation forms distributed to 58 municipalities. These are not health-only counts.",
      sourceUrl: "https://slp.gob.mx/ped/marco-juridico/metodologia/",
      healthStrategySourceUrl: "https://slp.gob.mx/secult/pdf/220408-PED-2021-2027-Completo.pdf",
      signals: Object.freeze([
        "primary_care_for_indigenous_and_marginalized_communities",
        "referral_and_counter_referral",
        "prehospital_emergency_service_network",
        "regional_hospital_infrastructure_and_maintenance",
        "medical_equipment_and_telemedicine",
        "regional_workforce_development"
      ]),
      signalAttribution: "These health themes are documented in the state strategy; the published summary does not attribute each theme to a separately counted citizen proposal."
    })
  }),
  Object.freeze({
    stateCode: "13",
    stateName: "Hidalgo",
    role: "access_gap_comparator",
    populationPrivateDwellings2025: 3237527,
    annualPopulationGrowth2020To2025Pct: 0.9,
    healthAccessDeprivation2024Pct: 43.5,
    evidence: Object.freeze({
      populationSourceId: "INEGI_EIC_2025_ENTITY",
      growthSourceId: "INEGI_EIC_2025_ENTITY_GROWTH",
      accessGapSourceId: "INEGI_MULTIDIMENSIONAL_POVERTY_2024_HEALTH_ACCESS"
    }),
    archetype: "unmet_access_and_first_contact_stress",
    stressDimensions: Object.freeze(["potential_unmet_access", "primary_care_coverage", "territorial_equity"]),
    citizenDemandEvidence: Object.freeze({
      sourceId: "HIDALGO_PED_2025_UPDATE_CITIZEN_PROPOSALS",
      sourceClass: "citizen_proposal_synthesis",
      consultationContext: "The 2025 PED update reports 18 citizen forums and 6,915 proposals overall. The health-related themes below are qualitative; no per-theme count is published in the cited synthesis.",
      sourceUrl: "https://planestataldedesarrollo.hidalgo.gob.mx/pdf/Actualizacion_PED_2025_2028_opt.pdf",
      signals: Object.freeze([
        "reported_need_for_hospitals",
        "reported_need_for_medicines",
        "reported_need_for_medical_personnel",
        "improved_health_service_access"
      ])
    })
  }),
  Object.freeze({
    stateCode: "15",
    stateName: "Estado de México",
    role: "population_scale_comparator",
    populationPrivateDwellings2025: 17561797,
    annualPopulationGrowth2020To2025Pct: 0.6,
    healthAccessDeprivation2024Pct: 40.2,
    evidence: Object.freeze({
      populationSourceId: "INEGI_EIC_2025_ENTITY",
      growthSourceId: "INEGI_EIC_2025_ENTITY_GROWTH",
      accessGapSourceId: "INEGI_MULTIDIMENSIONAL_POVERTY_2024_HEALTH_ACCESS",
      planSourceId: "EDOMEX_PROGRAMA_SECTORIAL_2024_2029"
    }),
    archetype: "high_population_scale_and_capacity_stress",
    stressDimensions: Object.freeze(["high_population_scale", "capacity_vs_demand", "metropolitan_queue_pressure", "underserved_area_coverage"]),
    citizenDemandEvidence: Object.freeze({
      sourceId: "EDOMEX_PDEM_2023_2029_CITIZEN_FORUM_WELLBEING",
      sourceClass: "citizen_forum_broad_social_wellbeing_proposals",
      consultationContext: "The Wellbeing forum reports more than 33,000 attendees and more than 900 proposals across broad social themes; the source does not identify all 900 as health proposals.",
      sourceUrl: "https://esp.edomex.gob.mx/sites/finanzas.edomex.gob.mx/files/files/DEF_GACETA_PDEM_2023-2029_V150324_2200hrs.pdf",
      signals: Object.freeze([
        "strengthen_access_to_health_services",
        "integrated_attention_to_vulnerable_groups"
      ]),
      signalAttribution: "Broad forum proposals, not a health-only complaint or demand dataset."
    })
  }),
  Object.freeze({
    stateCode: "11",
    stateName: "Guanajuato",
    role: "adjacent_regional_scale_comparator",
    populationPrivateDwellings2025: 6423384,
    annualPopulationGrowth2020To2025Pct: 0.8,
    healthAccessDeprivation2024Pct: 33.7,
    evidence: Object.freeze({
      populationSourceId: "INEGI_EIC_2025_ENTITY",
      growthSourceId: "INEGI_EIC_2025_ENTITY_GROWTH",
      accessGapSourceId: "INEGI_MULTIDIMENSIONAL_POVERTY_2024_HEALTH_ACCESS"
    }),
    archetype: "adjacent_state_scale_and_network_stress",
    stressDimensions: Object.freeze(["regional_population_scale", "interstate_coordination", "cross_boundary_referral_sensitivity"]),
    citizenDemandEvidence: Object.freeze({
      sourceId: "GUANAJUATO_PED_VISION_2050_CITIZEN_DIAGNOSIS",
      sourceClass: "citizen_participation_synthesis",
      sourceUrl: "https://iplaneg.guanajuato.gob.mx/wp-content/uploads/2024/02/GDSV_Plan_Estatal_de_Desarrollo_2050_Version_Sintesis.pdf",
      healthOnlyResponseCountPublished: false,
      signals: Object.freeze([
        "delayed_healthcare_attention",
        "medicine_shortages",
        "service_hours_not_matching_population_needs",
        "service_quality_and_patient_experience",
        "insufficient_health_workforce",
        "limited_psychological_support",
        "chronic_disease_disability_and_emergency_care",
        "mental_health_and_addiction_control",
        "health_promotion_and_disease_prevention",
        "accessibility_and_service_coverage",
        "infrastructure_equipment_and_technology_in_rural_or_vulnerable_areas",
        "more_trained_doctors_and_nurses"
      ])
    })
  })
]);

const ACCESS_GAP_DEFINITION = "Share of the state population with the 2024 social-indicator deprivation in access to health services, based on INEGI/ENIGH and CONEVAL methodology. It is not an encounter count, a facility-quality measure, a diagnosis rate or a service-utilization rate.";

export function buildCitizenDemandCalibrationPack() {
  const reference = MEXICO_SYNTHETIC_STATE_COMPARATORS.find(item => item.role === "target_state");
  if (!reference) throw new Error("Querétaro target-state reference is required");

  const priorityTotal = QUERETARO_CITIZEN_PRIORITY_REFERENCE.priorities.reduce(
    (sum, item) => sum + item.priorityWeight,
    0
  );
  if (Math.abs(priorityTotal - 1) > 1e-12) {
    throw new Error("Citizen-priority weights must sum to one");
  }

  return {
    metadata: {
      packageId: "medflow-citizen-demand-and-state-comparators",
      packageVersion: "0.1.0",
      classification: "public_evidence_seeded_synthetic_scenario_priors",
      targetStateCode: reference.stateCode,
      targetStateName: reference.stateName,
      populationBaseYear: 2025,
      accessGapIndicatorYear: 2024,
      purpose: "Scenario design and calibration planning for the Querétaro public-health prototype.",
      nonForecast: true,
      sourcePopulationUniverse: "EIC 2025 residents in occupied private dwellings",
      accessGapDefinition: ACCESS_GAP_DEFINITION
    },
    citizenPriorityReference: QUERETARO_CITIZEN_PRIORITY_REFERENCE,
    priorityScenarioCatalog: [
      {
        id: "qro_citizen_priority_reference",
        scenarioType: "priority_reference",
        includedPriorityIds: ["health_and_wellbeing", "addiction_prevention", "other_health_topics"],
        weightsAreDemandMultipliers: false,
        demandVolumeAdjustment: null,
        note: "Preserves the public consultation priority distribution without changing modeled visit or supply volumes."
      },
      {
        id: "qro_interdisciplinary_municipal_health_coverage",
        scenarioType: "service_coverage_stress",
        includedPriorityIds: ["health_and_wellbeing"],
        proposedMunicipalCoverageTarget: 18,
        serviceDomains: ["primary_care", "nutrition", "physical_therapy", "psychological_care"],
        requiresObservedBaselineCoverage: true,
        demandVolumeAdjustment: null,
        note: "Tests the capacity needed to plan for interdisciplinary services in each municipality; it does not claim current universal coverage."
      },
      {
        id: "qro_youth_addiction_prevention_and_referral",
        scenarioType: "prevention_and_referral_stress",
        includedPriorityIds: ["addiction_prevention"],
        targetAgeMin: 12,
        targetAgeMax: 29,
        serviceDomains: ["youth_prevention", "psychological_care", "addiction_treatment_referral", "municipal_coordination"],
        requiresAgeSpecificPopulationAndServiceEvidence: true,
        demandVolumeAdjustment: null,
        note: "Uses the PED age range as a cohort definition; demand intensity must come from age-specific evidence."
      },
      {
        id: "qro_unclassified_citizen_priority_reserve",
        scenarioType: "unclassified_priority",
        includedPriorityIds: ["other_health_topics"],
        weightsAreDemandMultipliers: false,
        demandVolumeAdjustment: null,
        note: "Keeps 24% visible without inventing subtopics or assigning artificial demand."
      }
    ],
    crossStateCitizenDemandScenarioCatalog: [
      {
        id: "cross_state_delayed_access_and_limited_hours",
        sourceStateCodes: ["11"],
        evidenceSignalIds: ["delayed_healthcare_attention", "service_hours_not_matching_population_needs"],
        modelDomains: ["arrival_queue", "service_rate", "opening_hours", "workforce_shift_coverage"],
        requiredCalibrationInputs: ["time_stamped_arrivals", "service_start_and_end_times", "service_calendar", "staffed_hours"],
        demandVolumeAdjustment: null
      },
      {
        id: "cross_state_medicine_and_supply_availability",
        sourceStateCodes: ["22", "13", "11"],
        evidenceSignalIds: ["infrastructure_equipment_and_medical_supply_needs", "reported_need_for_medicines", "medicine_shortages"],
        modelDomains: ["inventory", "supplier_lead_time", "partial_receipts", "stockout_duration", "procurement_budget"],
        requiredCalibrationInputs: ["sku_level_issue_history", "receipts", "purchase_orders", "supplier_service_history"],
        demandVolumeAdjustment: null
      },
      {
        id: "cross_state_workforce_and_psychological_care",
        sourceStateCodes: ["13", "11", "24"],
        evidenceSignalIds: ["reported_need_for_medical_personnel", "insufficient_health_workforce", "limited_psychological_support"],
        modelDomains: ["workforce_fte", "skill_mix", "shift_coverage", "psychological_care_capacity"],
        requiredCalibrationInputs: ["authorized_staffing_aggregates", "filled_and_vacant_fte", "service_specific_rosters", "absence_and_training"],
        demandVolumeAdjustment: null
      },
      {
        id: "cross_state_hospital_infrastructure_and_territorial_coverage",
        sourceStateCodes: ["22", "13", "11", "24"],
        evidenceSignalIds: ["reported_need_for_hospitals", "accessibility_and_service_coverage", "regional_hospital_infrastructure_and_maintenance"],
        modelDomains: ["facility_capacity", "municipal_coverage", "equipment_availability", "travel_and_referral"],
        requiredCalibrationInputs: ["CLUES_reconciled_facilities", "functional_capacity", "service_portfolio", "validated_catchments"],
        demandVolumeAdjustment: null
      },
      {
        id: "cross_state_chronic_disability_mental_health_and_emergency_services",
        sourceStateCodes: ["11", "22"],
        evidenceSignalIds: ["chronic_disease_disability_and_emergency_care", "mental_health_and_addiction_control", "youth_addiction_prevention_and_psychological_care_ages_12_to_29"],
        modelDomains: ["age_stratified_demand", "specialty_capacity", "mental_health", "emergency_and_referral"],
        requiredCalibrationInputs: ["age_sex_specific_population", "diagnosis_and_service_series", "referral_completions", "specialty_rosters"],
        demandVolumeAdjustment: null
      },
      {
        id: "cross_state_primary_care_indigenous_equity_and_prehospital_referral",
        sourceStateCodes: ["24"],
        evidenceSignalIds: ["primary_care_for_indigenous_and_marginalized_communities", "referral_and_counter_referral", "prehospital_emergency_service_network"],
        modelDomains: ["primary_care_coverage", "territorial_equity", "prehospital_transport", "referral_network"],
        requiredCalibrationInputs: ["authorized_population_denominators", "prehospital_dispatches", "referral_origination_and_completion", "travel_time_matrix"],
        demandVolumeAdjustment: null
      }
    ],
    stateComparators: MEXICO_SYNTHETIC_STATE_COMPARATORS.map(item => ({
      ...item,
      populationScaleRelativeToQueretaro: Number(
        (item.populationPrivateDwellings2025 / reference.populationPrivateDwellings2025).toFixed(6)
      ),
      accessGapIndicator: {
        valuePct: item.healthAccessDeprivation2024Pct,
        year: 2024,
        definition: ACCESS_GAP_DEFINITION,
        permittedUse: "contextual_gap_signal_and_sensitivity_stratification",
        prohibitedUse: "direct_multiplier_for_visits_admissions_diagnoses_or_inventory_consumption"
      },
      capacityParametersImportedFromComparator: false,
      serviceVolumeImportedFromComparator: false
    })),
    calibrationRules: [
      "Use EIC 2025 population as a demographic frame; preserve its private-dwelling universe and the separately reported collective-dwelling remainder.",
      "Use citizen-priority shares only to order scenario attention and service domains, never to allocate encounter, diagnosis, bed-day or SKU volumes.",
      "Use ENIGH/CONEVAL access deprivation as an access-gap context signal, never as an encounter-rate multiplier.",
      "Do not import comparator-state beds, staffing, facilities, procurement quantities, budgets or utilization as Querétaro observations.",
      "Normalize and validate SINBA/DGIS time series by institution, service definition, geography, age, sex, year and source status before calibration.",
      "Keep all synthetic demand uplifts configurable and uncalibrated until a matching official or institution-authorized denominator and outcome series exist."
    ],
    limitations: [
      "The Querétaro citizen-priority distribution is from the 2021–2027 state planning consultation and may not represent current 2027 priorities.",
      "The consultation's overall participation count is not a health-only survey sample.",
      "The 2024 health-service access deprivation indicator is not a measure of service utilization, clinical quality or facility capacity.",
      "State-level comparator figures cannot be downscaled to municipalities without suitable municipal survey estimates or administrative data.",
      "Archetypes are stress-test designs, not validated descriptions of every district or health unit in the comparator state.",
      "This package does not estimate real patient demand, real staffing or real hospital capacity."
    ]
  };
}

export function buildStateComparatorCsvRows(pack = buildCitizenDemandCalibrationPack()) {
  return pack.stateComparators.map(item => ({
    state_code: item.stateCode,
    state_name: item.stateName,
    role: item.role,
    archetype: item.archetype,
    population_private_dwellings_2025: item.populationPrivateDwellings2025,
    annual_population_growth_2020_2025_pct: item.annualPopulationGrowth2020To2025Pct,
    health_access_deprivation_2024_pct: item.healthAccessDeprivation2024Pct,
    population_scale_relative_to_queretaro: item.populationScaleRelativeToQueretaro,
    stress_dimensions: item.stressDimensions.join("|"),
    population_source_id: item.evidence.populationSourceId,
    growth_source_id: item.evidence.growthSourceId,
    access_gap_source_id: item.evidence.accessGapSourceId,
    citizen_demand_source_id: item.citizenDemandEvidence.sourceId,
    citizen_demand_source_class: item.citizenDemandEvidence.sourceClass,
    citizen_demand_signals: item.citizenDemandEvidence.signals.join("|"),
    citizen_demand_context: item.citizenDemandEvidence.consultationContext ?? item.citizenDemandEvidence.signalAttribution ?? "",
    capacity_parameters_imported: item.capacityParametersImportedFromComparator,
    service_volume_imported: item.serviceVolumeImportedFromComparator,
    evidence_class: "observed_state_level_context_not_hospital_calibration"
  }));
}

export function buildCrossStateCitizenDemandScenarioCsvRows(pack = buildCitizenDemandCalibrationPack()) {
  return pack.crossStateCitizenDemandScenarioCatalog.map(item => ({
    scenario_id: item.id,
    source_state_codes: item.sourceStateCodes.join("|"),
    evidence_signal_ids: item.evidenceSignalIds.join("|"),
    model_domains: item.modelDomains.join("|"),
    required_calibration_inputs: item.requiredCalibrationInputs.join("|"),
    demand_volume_adjustment: item.demandVolumeAdjustment,
    evidence_class: "qualitative_citizen_signal_scenario_unquantified"
  }));
}
