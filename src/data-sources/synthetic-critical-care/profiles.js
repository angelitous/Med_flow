const eicuLosQuantiles = {
  q1Days: 0.82,
  medianDays: 1.57,
  q3Days: 2.97
};
const normalQuantile75 = 0.6744897501960817;
const eicuLogMean = Math.log(eicuLosQuantiles.medianDays);
const eicuLogStandardDeviation =
  (Math.log(eicuLosQuantiles.q3Days) - Math.log(eicuLosQuantiles.q1Days)) /
  (2 * normalQuantile75);

export const DATASET_METHOD_PROFILES = {
  mimic: {
    sourceVersion: "3.1",
    referenceCohort: {
      release: "MIMIC-IV v3.1; published v3.0 scale figures retained in the v3.1 release notes",
      uniqueIndividuals: 364627,
      individualsWithHospitalization: 223452,
      hospitalAdmissions: 546028,
      icuStays: 94458,
      dataPeriod: "2008–2022",
      emergencyOnlyPatients: 141175,
      emergencyDepartmentStays: 425087,
      note: "Published source-cohort scale anchors only; not the size or distribution of this synthetic sample."
    },
    admittedPatientShare: 223452 / 364627,
    additionalAdmissionsPoissonMean: (546028 / 223452) - 1,
    icuStayPerAdmission: 94458 / 546028,
    syntheticVentilationProbability: 0.25,
    syntheticAgeSamplingYears: [18, 89],
    syntheticAdmissionEmergencyShareMethod: "APPROXIMATE_DERIVED_RATIO_NOT_A_PUBLISHED_CONDITIONAL_PROBABILITY",
    syntheticEmergencyDepartmentShare: (425087 - 141175) / 546028,
    edTriageMissingness: {
      temperature: 23415 / 425087,
      heartRate: 17090 / 425087,
      respiratoryRate: 20353 / 425087,
      oxygenSaturation: 20596 / 425087,
      systolicBloodPressure: 18291 / 425087,
      diastolicBloodPressure: 19091 / 425087,
      acuity: 6987 / 425087
    },
    edVitalSignMissingness: {
      temperature: 564968 / 1564610,
      heartRate: 69710 / 1564610,
      respiratoryRate: 89393 / 1564610,
      oxygenSaturation: 135836 / 1564610,
      systolicBloodPressure: 81256 / 1564610,
      diastolicBloodPressure: 81256 / 1564610
    },
    structuralRules: [
      "subject_id identifies a person; hadm_id identifies one hospitalization.",
      "stay_id identifies an ICU stay and is linked to subject_id and hadm_id.",
      "hosp and icu are separate provenance modules.",
      "ICU event tables use stay_id and itemid to link a stay and its concept dictionary.",
      "chartevents are event-time observations; they are not forced into a five-minute series."
    ],
    nonPaperAssumptions: [
      "Age sampling, admission LOS, event density, synthetic diagnosis mix, vital-value noise, medication choices and ventilation probability are software-test assumptions.",
      "The derived ED-linked-admission share uses ED stay counts minus ED-only patients divided by hospital admissions; it is an approximation, not a published conditional probability, and does not force exact cohort counts.",
      "The ED transport/disposition mixture is weighted from the official ED table category counts; this is distributional scaffolding, not a clinical outcome model.",
      "ED missingness rates are taken from the official MIMIC-IV-ED v2.1 table documentation and used as approximate QA parameters; they are not asserted as v3.1 rates.",
      "This structural subset intentionally omits many official MIMIC-IV tables and is not a drop-in replacement for the full database."
    ]
  },
  eicu: {
    sourceVersion: "2.0",
    referenceCohort: {
      release: "eICU Collaborative Research Database v2.0",
      uniquePatients: 139367,
      patientUnitEncounters: 200859,
      hospitals: 208,
      units: 335,
      dataPeriod: "2014–2015",
      note: "Published source-cohort scale anchors only; this synthetic sample is generated at the requested size."
    },
    paperParameters: {
      ageMeanYears: 62.1,
      ageStandardDeviationYears: 16.7,
      genderMaleShare: 0.5396,
      genderFemaleShare: 0.4595,
      genderOtherShare: 0.0009,
      icuLosQuantilesDays: eicuLosQuantiles,
      icuLosLogMean: eicuLogMean,
      icuLosLogStandardDeviation: eicuLogStandardDeviation,
      ventilationRateRange: [0.20, 0.33],
      intubationRateRange: [0.15, 0.24],
      dialysisRateRange: [0.03, 0.05],
      observedHospitalMortalityShare: 0.054
    },
    ventilationProbability: (0.20 + 0.33) / 2,
    intubationProbability: (0.15 + 0.24) / 2,
    intubationConditionalOnVentilation: ((0.15 + 0.24) / 2) / ((0.20 + 0.33) / 2),
    dialysisProbability: (0.03 + 0.05) / 2,
    icuLosLogMean: eicuLogMean,
    icuLosLogStandardDeviation: eicuLogStandardDeviation,
    genderMaleShare: 0.5396,
    interfaceCoverage: {
      lab: 0.88,
      vitalPeriodic: 0.92,
      medication: 0.78,
      intakeOutput: 0.8
    },
    engineeringAssumptions: {
      repeatPatientReadmissionProbability: ((200859 / 139367) - 1) / (1 - 0.054),
      repeatPatientReadmissionMethod: "One Bernoulli readmission opportunity per unique person; probability is adjusted for the independent 5.4% synthetic mortality setting to approximate the source cohort mean encounters-per-person, not the empirical repeat-count distribution.",
      admissionDrugRecordProbability: 0.04,
      unitTransferProbability: 0.15,
      unitTransferProbabilitySource: "ENGINEERING_STRESS_PARAMETER_NOT_AN_EICU_PAPER_PREVALENCE",
      eventGenerationProbabilities: {
        allergy: 0.08,
        carePlanCareProvider: 0.25,
        carePlanEol: 0.03,
        carePlanGeneral: 0.35,
        carePlanGoal: 0.25,
        carePlanInfectiousDisease: 0.08,
        customLabConditionalOnLabInterface: 0.15,
        note: 0.4,
        nurseAssessment: 0.6,
        nurseCare: 0.6,
        physicalExam: 0.75,
        microLab: 0.08
      },
      hospitalSizeCategoryProbabilities: { under100Beds: 0.25, beds100to249: 0.45, beds250to499: 0.22, beds500Plus: 0.08 },
      unitAllocationWeightsByHospitalSize: { under100Beds: 1, beds100to249: 1.3, beds250to499: 2, beds500Plus: 3.2 },
      interfaceCoverageSource: "ENGINEERING_STRESS_PARAMETER_NOT_AN_EICU_PAPER_ESTIMATE",
      hospitalSizeCategorySource: "ENGINEERING_SHAPE_ONLY; THE PAPER STATES MOST ENCOUNTERS COME FROM SMALL_AND_MEDIUM_HOSPITALS_BUT_DOES_NOT_PROVIDE_THESE_CATEGORICAL_WEIGHTS_HERE",
      periodicObservationIntervalMinutes: 5,
      periodicValuesInterpretation: "Synthetic 5-minute monitor-summary rows; source documentation describes 1-minute averages archived as 5-minute medians.",
      missingInterfaceSemantics: "No row may mean the hospital/unit interface was unavailable; it must not be interpreted as proof that an event did not occur.",
      interventionProbabilities: "Midpoints of reported ranges are used only to construct synthetic test scenarios; rates vary by query method and are not treated as validated prevalence estimates.",
      clinicalValueGeneration: "Bounded random-walk values are generated for software tests only; no diagnostic or treatment truth is implied."
    },
    structuralRules: [
      "patientUnitStayID uniquely identifies one ICU unit stay.",
      "patientHealthSystemStayID groups a hospital-system stay; uniquePid links deidentified repeated stays.",
      "hospitalID identifies a contributing hospital; wardID identifies a unit.",
      "Times in patient-related clinical tables are commonly represented as minute offsets from unit admission.",
      "medication contains active medication orders and does not prove administration; infusionDrug holds continuous-infusion details.",
      "vitalPeriodic represents monitor-derived 5-minute median values and is not bedside-provider-validated.",
      "vitalPeriodic.saO2 represents monitor SpO2, not arterial blood-gas oxygen saturation.",
      "A patientHealthSystemStayID may group multiple patientUnitStayID unit stays; unitVisitNumber and unitStayType distinguish the sequence, and each unit stay has its own minute-offset origin."
    ],
    nonPaperAssumptions: [
      "Synthetic hospital-specific interface availability, visit recurrence, unit-transfer frequency, non-clinical missingness, lab frequency, drug lists, measurement noise and event density are configurable stress assumptions.",
      "The generator creates a selected table subset, not every table in eICU-CRD v2.0."
    ]
  }
};
