import json
from pathlib import Path

CONTENT_VERSION = "1.0.0"

SPECIMENS = [
    {
        "id": "granite",
        "name": "Granite",
        "category": "rock",
        "description": "Coarse-grained (phaneritic) felsic intrusive igneous rock composed visibly of interlocking mineral grains.",
        "chemical_formula": None,
        "composition_notes": "Composite rock: predominantly quartz and alkali/plagioclase feldspars with minor biotite, muscovite, or hornblende. Composition varies across plutons.",
        "mohs_hardness_min": 6.0,
        "mohs_hardness_max": 7.0,
        "specific_gravity_min": 2.6,
        "specific_gravity_max": 2.75,
        "luster": "Composite (vitreous quartz grains; pearly/vitreous feldspar cleavage faces)",
        "streak": "Variable / non-diagnostic for composite rocks",
        "cleavage": "No bulk rock cleavage; individual feldspar grains show two cleavage planes near 90 deg",
        "fracture": "Irregular, granular",
        "crystal_system": "Composite aggregate (not a single mineral)",
        "color_range": "White, pink, gray, or speckled black-and-white depending on feldspar and mafic content. Color alone is not diagnostic.",
        "diagnostic_features": [
            "Visible interlocking coarse crystals (typically >1-2 mm) without foliation",
            "Translucent glassy gray quartz mixed with opaque white/pink feldspar",
            "Scattered dark mica (biotite) or amphibole flecks"
        ],
        "lookalikes": [
            {"name": "Gneiss", "difference": "Gneiss shows compositional banding/foliation; granite has randomly oriented interlocking crystals."},
            {"name": "Diorite", "difference": "Diorite typically lacks abundant quartz and contains darker plagioclase/hornblende."}
        ],
        "verification_notes": "A photograph cannot confirm bulk mineral percentages (QAPF classification) or distinguish granite from granodiorite or unfoliated gneiss.",
        "safety_note": "Wear eye protection before any mechanical scratch or fracture test; avoid inhaling silica dust if cut or crushed.",
        "reference_image_path": None,
        "reference_image_source": "pending_sourcing",
        "reference_image_license": "pending_sourcing",
        "reference_image_attribution": "pending_sourcing",
        "content_version": CONTENT_VERSION
    },
    {
        "id": "basalt",
        "name": "Basalt",
        "category": "rock",
        "description": "Fine-grained (aphanitic) dark mafic extrusive volcanic rock, sometimes vesicular.",
        "chemical_formula": None,
        "composition_notes": "Composite rock: primarily calcic plagioclase and pyroxene, often with olivine or accessory magnetite.",
        "mohs_hardness_min": 5.5,
        "mohs_hardness_max": 6.5,
        "specific_gravity_min": 2.8,
        "specific_gravity_max": 3.0,
        "luster": "Dull to earthy (subvitreous on fresh fracture)",
        "streak": "Grayish to non-diagnostic",
        "cleavage": "None in bulk rock",
        "fracture": "Irregular to subconchoidal",
        "crystal_system": "Composite microcrystalline aggregate",
        "color_range": "Dark gray to black when fresh; brownish or reddish when weathered. Color alone is not diagnostic.",
        "diagnostic_features": [
            "Very fine-grained dark matrix where individual crystals are mostly too small to see unaided",
            "May contain gas vesicles (holes) or occasional phenocrysts (e.g., green olivine)"
        ],
        "lookalikes": [
            {"name": "Slate / Dark Shale", "difference": "Basalt lacks thin slaty cleavage or fissility and is notably harder and denser."},
            {"name": "Meteorite / Slag", "difference": "Dark weathered basalt is a common terrestrial meteorite lookalike; vesicular industrial slag often looks glassy."}
        ],
        "verification_notes": "Dark aphanitic rocks look nearly identical in photographs; thin-section petrography or geochemistry distinguishes basalt from andesite or diabase.",
        "safety_note": "Fresh volcanic edges can be sharp. Wear eye protection and PPE for physical testing.",
        "reference_image_path": None,
        "reference_image_source": "pending_sourcing",
        "reference_image_license": "pending_sourcing",
        "reference_image_attribution": "pending_sourcing",
        "content_version": CONTENT_VERSION
    },
    {
        "id": "sandstone",
        "name": "Sandstone",
        "category": "rock",
        "description": "Clastic sedimentary rock composed of cemented sand-sized mineral and rock grains (0.0625-2 mm).",
        "chemical_formula": None,
        "composition_notes": "Commonly quartz-dominated grains with feldspar or lithic fragments held together by silica, calcite, clay, or iron-oxide cement.",
        "mohs_hardness_min": 3.0,
        "mohs_hardness_max": 7.0,
        "specific_gravity_min": 2.1,
        "specific_gravity_max": 2.7,
        "luster": "Dull, gritty, or sugary",
        "streak": "Variable (grain/cement dependent)",
        "cleavage": "None; may break along bedding planes",
        "fracture": "Granular, rough (sandpaper feel)",
        "crystal_system": "Clastic sedimentary aggregate",
        "color_range": "Tan, buff, red, brown, yellow, gray, or white depending on cement and impurities. Color alone is not diagnostic.",
        "diagnostic_features": [
            "Visible sand-sized grains with gritty texture",
            "Often exhibits sedimentary bedding, cross-bedding, or graded layers"
        ],
        "lookalikes": [
            {"name": "Quartzite", "difference": "In sandstone, fractures go around grains (gritty); in quartzite, fractures cut cleanly across fused grains."},
            {"name": "Limestone", "difference": "Fine carbonate rocks feel smooth rather than sandy and effervesce in dilute acid."}
        ],
        "verification_notes": "A photo cannot measure grain cement strength or reliably separate poorly sorted sandstone from siltstone or arkose.",
        "safety_note": "Wear eye protection during scratch testing and avoid breathing quartz dust from friable samples.",
        "reference_image_path": None,
        "reference_image_source": "pending_sourcing",
        "reference_image_license": "pending_sourcing",
        "reference_image_attribution": "pending_sourcing",
        "content_version": CONTENT_VERSION
    },
    {
        "id": "limestone",
        "name": "Limestone",
        "category": "rock",
        "description": "Sedimentary rock composed primarily of calcium carbonate (calcite/aragonite), often formed biologically or chemically.",
        "chemical_formula": None,
        "composition_notes": "Predominantly CaCO3 (calcite), with variable amounts of dolomite, clay, chert, or shell/fossil fragments.",
        "mohs_hardness_min": 2.5,
        "mohs_hardness_max": 4.0,
        "specific_gravity_min": 2.5,
        "specific_gravity_max": 2.75,
        "luster": "Dull, earthy, to micro-crystalline",
        "streak": "White",
        "cleavage": "None in bulk rock",
        "fracture": "Conchoidal to uneven (micritic) or rough",
        "crystal_system": "Carbonate rock aggregate",
        "color_range": "White, cream, gray, tan, to dark gray/black if organic-rich. Color alone is not diagnostic.",
        "diagnostic_features": [
            "Fine uniform or bioclastic texture, often containing visible shell fragments or ooids",
            "Softer than steel knife (~3 Mohs); briskly effervesces in cold dilute HCl (laboratory/supervised test only)"
        ],
        "lookalikes": [
            {"name": "Dolostone / Marble", "difference": "Marble shows interlocking recrystallized sugary grains; dolostone reacts weakly unless powdered."},
            {"name": "Fine Sandstone / Shale", "difference": "Limestone lacks sandy grit and slaty/fissile clay parting."}
        ],
        "verification_notes": "Carbonate identity requires physical hardness and supervised acid-reaction confirmation; photos cannot distinguish micritic limestone from chert or dolostone.",
        "safety_note": "Do NOT perform acid tests casually—dilute hydrochloric acid causes chemical burns and damages specimens; requires training and PPE.",
        "reference_image_path": None,
        "reference_image_source": "pending_sourcing",
        "reference_image_license": "pending_sourcing",
        "reference_image_attribution": "pending_sourcing",
        "content_version": CONTENT_VERSION
    },
    {
        "id": "shale",
        "name": "Shale",
        "category": "rock",
        "description": "Fine-grained clastic sedimentary rock characterized by thin, fissile layers formed from compacted mud and clay.",
        "chemical_formula": None,
        "composition_notes": "Clay minerals (illite, kaolinite, smectite) and fine silt-sized quartz with variable organic matter or iron oxides.",
        "mohs_hardness_min": 2.0,
        "mohs_hardness_max": 3.0,
        "specific_gravity_min": 2.4,
        "specific_gravity_max": 2.8,
        "luster": "Dull to earthy (not shiny like phyllite/slate)",
        "streak": "Light gray to brownish, soft",
        "cleavage": "Fissile parting along bedding laminations",
        "fracture": "Flaky, splintery along thin sheets",
        "crystal_system": "Clastic mudstone aggregate",
        "color_range": "Gray, black, brown, red, or greenish depending on oxidation and organic carbon. Color alone is not diagnostic.",
        "diagnostic_features": [
            "Very fine clay/silt grain size invisible to the naked eye",
            "Splits easily into thin, flaky plates (fissility) and smells earthy when damp"
        ],
        "lookalikes": [
            {"name": "Slate", "difference": "Slate is harder, denser, rings slightly when tapped gently, and has flat metamorphic cleavage rather than crumbly fissility."},
            {"name": "Basalt", "difference": "Basalt is much harder, non-layered, and cannot be scratched easily."}
        ],
        "verification_notes": "Transition between mudstone, shale, and low-grade slate is gradational and cannot be confirmed solely from a photo.",
        "safety_note": "Fissile layers crumble easily; wear eye protection and avoid damaging delicate fossil-bearing slabs.",
        "reference_image_path": None,
        "reference_image_source": "pending_sourcing",
        "reference_image_license": "pending_sourcing",
        "reference_image_attribution": "pending_sourcing",
        "content_version": CONTENT_VERSION
    },
    {
        "id": "marble",
        "name": "Marble",
        "category": "rock",
        "description": "Non-foliated metamorphic rock composed of recrystallized carbonate minerals, typically formed from limestone or dolostone.",
        "chemical_formula": None,
        "composition_notes": "Recrystallized calcite (CaCO3) and/or dolomite, often with mineral veins or accessory graphite/silicates.",
        "mohs_hardness_min": 3.0,
        "mohs_hardness_max": 4.0,
        "specific_gravity_min": 2.6,
        "specific_gravity_max": 2.8,
        "luster": "Sugary / sparkling crystalline faces on fresh surfaces; waxy/vitreous when polished",
        "streak": "White",
        "cleavage": "Individual calcite grains show rhombohedral cleavage",
        "fracture": "Granular, sugary",
        "crystal_system": "Metamorphic carbonate aggregate",
        "color_range": "White, cream, pink, green, gray, or veined. Color alone is not diagnostic.",
        "diagnostic_features": [
            "Interlocking sugary calcite crystals visible on unpolished broken surfaces",
            "Relatively soft (~3 Mohs; scratched by steel) and lacks foliation"
        ],
        "lookalikes": [
            {"name": "Quartzite", "difference": "Quartzite is Mohs ~7 and scratches glass/steel; marble is Mohs ~3 and easily scratched by steel."},
            {"name": "Calcite (single crystal)", "difference": "Marble is a polycrystalline rock mass rather than a single cleavable crystal."}
        ],
        "verification_notes": "Polished white marble and white quartzite look indistinguishable in photos without a hardness or carbonate test.",
        "safety_note": "Scratch tests leave permanent marks on polished specimens; use PPE and appropriate test locations.",
        "reference_image_path": None,
        "reference_image_source": "pending_sourcing",
        "reference_image_license": "pending_sourcing",
        "reference_image_attribution": "pending_sourcing",
        "content_version": CONTENT_VERSION
    },
    {
        "id": "slate",
        "name": "Slate",
        "category": "rock",
        "description": "Fine-grained, strongly foliated low-grade metamorphic rock derived from shale or mudstone.",
        "chemical_formula": None,
        "composition_notes": "Fine-grained quartz, muscovite/sericite, and chlorite aligned in flat cleavage planes.",
        "mohs_hardness_min": 2.5,
        "mohs_hardness_max": 4.0,
        "specific_gravity_min": 2.7,
        "specific_gravity_max": 2.85,
        "luster": "Dull to very faintly satiny",
        "streak": "Light gray",
        "cleavage": "Well-developed flat slaty cleavage",
        "fracture": "Planar slabs, sharp edges",
        "crystal_system": "Foliated metamorphic aggregate",
        "color_range": "Dark gray, blue-gray, black, green, or purplish-red. Color alone is not diagnostic.",
        "diagnostic_features": [
            "Splits into remarkably flat, rigid, smooth sheets",
            "Harder and less crumbly than shale; duller than silky phyllite"
        ],
        "lookalikes": [
            {"name": "Shale", "difference": "Shale crumbles more easily, feels earthy, and splits unevenly along sedimentary bedding."},
            {"name": "Phyllite / Basalt", "difference": "Phyllite has a noticeable silky sheen; basalt is massive without planar splitting."}
        ],
        "verification_notes": "Distinguishing high-compaction shale, slate, and fine phyllite from a single top-down photo can be unreliable.",
        "safety_note": "Thin split slate edges can be razor-sharp; handle carefully.",
        "reference_image_path": None,
        "reference_image_source": "pending_sourcing",
        "reference_image_license": "pending_sourcing",
        "reference_image_attribution": "pending_sourcing",
        "content_version": CONTENT_VERSION
    },
    {
        "id": "quartz",
        "name": "Quartz",
        "category": "mineral_ore",
        "description": "Abundant tectosilicate mineral forming hexagonal prisms or massive crystalline aggregates.",
        "chemical_formula": "SiO2",
        "composition_notes": "Silicon dioxide; trace impurities produce color varieties (amethyst, citrine, smoky, rose, milky).",
        "mohs_hardness_min": 7.0,
        "mohs_hardness_max": 7.0,
        "specific_gravity_min": 2.65,
        "specific_gravity_max": 2.65,
        "luster": "Vitreous (glassy) on crystal faces; greasy on fractures",
        "streak": "White (harder than standard porcelain streak plate)",
        "cleavage": "None",
        "fracture": "Conchoidal",
        "crystal_system": "Trigonal (hexagonal prism habit)",
        "color_range": "Colorless, white (milky), purple, yellow, pink, gray, or brown. Color alone is not diagnostic.",
        "diagnostic_features": [
            "Six-sided prismatic crystals with horizontal striations on prism faces",
            "Conchoidal fracture, glassy luster, no cleavage, Mohs 7 (scratches glass)"
        ],
        "lookalikes": [
            {"name": "Calcite", "difference": "Calcite is Mohs 3, shows perfect rhombohedral cleavage, and lacks conchoidal fracture."},
            {"name": "Halite / Gypsum", "difference": "Halite and gypsum are very soft (Mohs 2-2.5) and show distinct cleavage."}
        ],
        "verification_notes": "Clear/white quartz, calcite, gypsum, and halite can appear similar visually; hardness and cleavage confirm identity.",
        "safety_note": "Broken quartz exhibits sharp glass-like conchoidal edges; wear eye protection when handling or testing.",
        "reference_image_path": None,
        "reference_image_source": "pending_sourcing",
        "reference_image_license": "pending_sourcing",
        "reference_image_attribution": "pending_sourcing",
        "content_version": CONTENT_VERSION
    },
    {
        "id": "calcite",
        "name": "Calcite",
        "category": "mineral_ore",
        "description": "Common carbonate mineral exhibiting strong rhombohedral cleavage and optical double refraction in clear crystals.",
        "chemical_formula": "CaCO3",
        "composition_notes": "Calcium carbonate; may contain trace Mg, Fe, or Mn.",
        "mohs_hardness_min": 3.0,
        "mohs_hardness_max": 3.0,
        "specific_gravity_min": 2.71,
        "specific_gravity_max": 2.71,
        "luster": "Vitreous to pearly or earthy",
        "streak": "White",
        "cleavage": "Perfect in 3 directions (rhombohedral, ~75 deg / 105 deg)",
        "fracture": "Conchoidal (rarely seen due to cleavage)",
        "crystal_system": "Trigonal",
        "color_range": "Colorless, white, honey-yellow, pink, orange, gray, or pale blue. Color alone is not diagnostic.",
        "diagnostic_features": [
            "Three cleavage directions forming tilted rhombohedra (not 90 deg cubes)",
            "Mohs 3 (scratched by copper coin / steel, not fingernail); clear crystals show double refraction"
        ],
        "lookalikes": [
            {"name": "Quartz", "difference": "Quartz is Mohs 7 and has no cleavage."},
            {"name": "Halite / Gypsum", "difference": "Halite cleaves at 90 deg cubes; gypsum is Mohs 2 (fingernail scratches it)."}
        ],
        "verification_notes": "A photo cannot verify Mohs 3 hardness or acid effervescence; clear cleavage angles are key visual cues.",
        "safety_note": "Avoid casual acid testing; dilute HCl requires chemical PPE and supervision.",
        "reference_image_path": None,
        "reference_image_source": "pending_sourcing",
        "reference_image_license": "pending_sourcing",
        "reference_image_attribution": "pending_sourcing",
        "content_version": CONTENT_VERSION
    },
    {
        "id": "gypsum",
        "name": "Gypsum",
        "category": "mineral_ore",
        "description": "Soft evaporite sulfate mineral occurring as transparent selenite plates, fibrous satin spar, or massive alabaster.",
        "chemical_formula": "CaSO4*2H2O",
        "composition_notes": "Hydrated calcium sulfate.",
        "mohs_hardness_min": 2.0,
        "mohs_hardness_max": 2.0,
        "specific_gravity_min": 2.31,
        "specific_gravity_max": 2.33,
        "luster": "Vitreous, pearly on cleavage planes, or silky (satin spar)",
        "streak": "White",
        "cleavage": "Perfect in one direction {010}, distinct in two others",
        "fracture": "Conchoidal to splintery",
        "crystal_system": "Monoclinic",
        "color_range": "Colorless, white, pale gray, amber, or pinkish. Color alone is not diagnostic.",
        "diagnostic_features": [
            "Very soft (Mohs 2 — easily scratched by a fingernail)",
            "Pearly/silky luster or thin flexible cleavage sheets (selenite)"
        ],
        "lookalikes": [
            {"name": "Calcite / Quartz", "difference": "Calcite (Mohs 3) and quartz (Mohs 7) cannot be scratched by a fingernail."},
            {"name": "Halite", "difference": "Halite has 90 deg cubic cleavage and dissolves rapidly in water."}
        ],
        "verification_notes": "Because gypsum is very soft, even gentle handling or scratch tests can mark the crystal surface.",
        "safety_note": "Do not wet or scratch delicate selenite/alabaster specimens unnecessarily.",
        "reference_image_path": None,
        "reference_image_source": "pending_sourcing",
        "reference_image_license": "pending_sourcing",
        "reference_image_attribution": "pending_sourcing",
        "content_version": CONTENT_VERSION
    },
    {
        "id": "halite",
        "name": "Halite",
        "category": "mineral_ore",
        "description": "Evaporite halide mineral (rock salt) forming cubic crystals and 90-degree cubic cleavage blocks.",
        "chemical_formula": "NaCl",
        "composition_notes": "Sodium chloride; inclusions can tint crystals orange, pink, or blue.",
        "mohs_hardness_min": 2.0,
        "mohs_hardness_max": 2.5,
        "specific_gravity_min": 2.16,
        "specific_gravity_max": 2.16,
        "luster": "Vitreous",
        "streak": "White",
        "cleavage": "Perfect cubic in 3 directions at 90 deg",
        "fracture": "Conchoidal to uneven",
        "crystal_system": "Isometric (cubic)",
        "color_range": "Colorless, white, pale pink, orange, or blue. Color alone is not diagnostic.",
        "diagnostic_features": [
            "Cubic crystals (often hopper-faced) and 90-degree cleavage steps",
            "Low density (~2.16) and water solubility"
        ],
        "lookalikes": [
            {"name": "Calcite", "difference": "Calcite cleavage angles are ~75/105 deg (tilted rhombohedra), not 90 deg cubes."},
            {"name": "Quartz / Gypsum", "difference": "Quartz lacks cubic cleavage; gypsum is monoclinic and not 90 deg cubic."}
        ],
        "verification_notes": "Do not rely on licking/tasting unknown rock specimens—workstation specimens may be contaminated or misidentified toxic minerals.",
        "safety_note": "NEVER taste or lick geological specimens. Store halite in dry conditions because humidity dissolves it.",
        "reference_image_path": None,
        "reference_image_source": "pending_sourcing",
        "reference_image_license": "pending_sourcing",
        "reference_image_attribution": "pending_sourcing",
        "content_version": CONTENT_VERSION
    },
    {
        "id": "pyrite",
        "name": "Pyrite",
        "category": "mineral_ore",
        "description": "Brassy yellow iron sulfide mineral ('fool's gold') forming cubes, pyritohedra, octahedra, or granular masses.",
        "chemical_formula": "FeS2",
        "composition_notes": "Iron disulfide.",
        "mohs_hardness_min": 6.0,
        "mohs_hardness_max": 6.5,
        "specific_gravity_min": 4.95,
        "specific_gravity_max": 5.10,
        "luster": "Metallic, bright brass-yellow",
        "streak": "Greenish-black to brownish-black",
        "cleavage": "Indistinct",
        "fracture": "Conchoidal to uneven, brittle",
        "crystal_system": "Isometric",
        "color_range": "Pale brass-yellow, sometimes tarnished brownish or iridescent. Color alone is not diagnostic.",
        "diagnostic_features": [
            "Metallic brass-yellow color with striated cubic or 12-sided faces",
            "Brittle and hard (Mohs 6-6.5 — harder than steel knife/gold); dark greenish-black streak"
        ],
        "lookalikes": [
            {"name": "Chalcopyrite", "difference": "Chalcopyrite is deeper yellow, softer (Mohs 3.5-4), and easily scratched by steel."},
            {"name": "Native Gold", "difference": "Gold is malleable (dents instead of shattering), much softer (~2.5-3), and has a yellow streak."}
        ],
        "verification_notes": "Photographs with warm lighting can make pyrite, chalcopyrite, and marcasite look nearly identical.",
        "safety_note": "Brittle fragments can fly if struck; wear eye protection. Wash hands after handling sulfide ores and store away from high humidity.",
        "reference_image_path": None,
        "reference_image_source": "pending_sourcing",
        "reference_image_license": "pending_sourcing",
        "reference_image_attribution": "pending_sourcing",
        "content_version": CONTENT_VERSION
    },
    {
        "id": "galena",
        "name": "Galena",
        "category": "mineral_ore",
        "description": "Primary ore of lead; bright silver-gray metallic mineral with prominent 90-degree cubic cleavage and very high density.",
        "chemical_formula": "PbS",
        "composition_notes": "Lead(II) sulfide; may contain trace silver.",
        "mohs_hardness_min": 2.5,
        "mohs_hardness_max": 2.5,
        "specific_gravity_min": 7.4,
        "specific_gravity_max": 7.6,
        "luster": "Bright metallic on fresh faces; dull lead-gray when oxidized",
        "streak": "Lead-gray to grayish-black",
        "cleavage": "Perfect cubic in 3 directions at 90 deg",
        "fracture": "Subconchoidal (dominated by stepped cubic cleavage)",
        "crystal_system": "Isometric",
        "color_range": "Lead-gray to bright silver-gray. Color alone is not diagnostic.",
        "diagnostic_features": [
            "Stepped 90-degree cubic cleavage blocks with bright metallic sheen",
            "Very high density (SG ~7.5) and soft (~2.5 Mohs)"
        ],
        "lookalikes": [
            {"name": "Magnetite", "difference": "Magnetite lacks 90 deg cubic cleavage, is much harder (5.5-6.5), and is strongly magnetic."},
            {"name": "Specular Hematite / Sphalerite", "difference": "Hematite has a reddish-brown streak and lacks cubic cleavage."}
        ],
        "verification_notes": "Visual inspection cannot confirm silver content or distinguish tarnished galena from other dark metallic sulfides without density/cleavage checks.",
        "safety_note": "LEAD HAZARD (PbS): Avoid generating dust, grinding, sanding, or licking. Do NOT perform casual powder/streak scraping without containment; wash hands thoroughly after handling and use gloves/PPE as appropriate.",
        "reference_image_path": None,
        "reference_image_source": "pending_sourcing",
        "reference_image_license": "pending_sourcing",
        "reference_image_attribution": "pending_sourcing",
        "content_version": CONTENT_VERSION
    },
    {
        "id": "magnetite",
        "name": "Magnetite",
        "category": "mineral_ore",
        "description": "Strongly ferrimagnetic iron oxide mineral forming black metallic grains, granular masses, or octahedral crystals.",
        "chemical_formula": "Fe3O4",
        "composition_notes": "Iron(II,III) oxide.",
        "mohs_hardness_min": 5.5,
        "mohs_hardness_max": 6.5,
        "specific_gravity_min": 5.15,
        "specific_gravity_max": 5.18,
        "luster": "Metallic to submetallic or dull",
        "streak": "Black",
        "cleavage": "None (octahedral parting may occur)",
        "fracture": "Subconchoidal to uneven",
        "crystal_system": "Isometric",
        "color_range": "Iron-black to dark gray, sometimes with rusty surface alteration. Color alone is not diagnostic.",
        "diagnostic_features": [
            "Strongly attracted to a magnet (and occasionally naturally magnetized as lodestone)",
            "Black streak (distinguishes from hematite's red-brown streak)"
        ],
        "lookalikes": [
            {"name": "Hematite", "difference": "Hematite is non-magnetic (or very weakly magnetic) and leaves a cherry-red/reddish-brown streak."},
            {"name": "Basalt / Meteorite-like specimen", "difference": "Fine massive magnetite can resemble dark rocks or iron-rich meteorite lookalikes; magnetism alone does NOT prove a meteorite."}
        ],
        "verification_notes": "A photograph cannot detect magnetism or distinguish magnetite from ilmenite, chromite, or specular hematite.",
        "safety_note": "Keep strong test magnets away from sensitive electronics and magnetic media. Wear PPE during streak testing.",
        "reference_image_path": None,
        "reference_image_source": "pending_sourcing",
        "reference_image_license": "pending_sourcing",
        "reference_image_attribution": "pending_sourcing",
        "content_version": CONTENT_VERSION
    },
    {
        "id": "fossil_bearing_material",
        "name": "Fossil-bearing material",
        "category": "visual_triage",
        "description": "Broad visual screening class for rocks containing visible preserved biological structures (shells, crinoids, plant impressions, bone/wood textures).",
        "chemical_formula": None,
        "composition_notes": "Usually sedimentary matrix (limestone, shale, sandstone, chert) with mineralized or mold/cast organic remains (calcite, silica, pyrite, phosphate).",
        "mohs_hardness_min": None,
        "mohs_hardness_max": None,
        "specific_gravity_min": None,
        "specific_gravity_max": None,
        "luster": "Variable (depends on host matrix and permineralization)",
        "streak": "Variable / non-diagnostic",
        "cleavage": "Depends on host matrix",
        "fracture": "Depends on host matrix",
        "crystal_system": "Biological/sedimentary composite",
        "color_range": "Highly variable depending on host rock and mineral replacement. Color is not diagnostic.",
        "diagnostic_features": [
            "Repeating anatomical symmetry, ribbing, chambers, septa, or cellular/wood structure",
            "Embedded in sedimentary host matrix"
        ],
        "lookalikes": [
            {"name": "Pseudofossils (dendrites, concretions)", "difference": "Mineral growths and weathered nodules often mimic bones, eggs, or shells without true biological structure."},
            {"name": "Limestone / Shale", "difference": "Fossil-bearing slabs are subsets of sedimentary hosts; unpatterned matrix classifies as the host rock."}
        ],
        "verification_notes": "VISUAL SCREENING ONLY: Does not identify species, geological age, or authenticity; pseudofossils commonly fool image classifiers.",
        "safety_note": "Do not apply acid or destructive scratch tests to potential fossils; check local laws regarding fossil collection.",
        "reference_image_path": None,
        "reference_image_source": "pending_sourcing",
        "reference_image_license": "pending_sourcing",
        "reference_image_attribution": "pending_sourcing",
        "content_version": CONTENT_VERSION
    },
    {
        "id": "meteorite_like_specimen",
        "name": "Meteorite-like specimen",
        "category": "visual_triage",
        "description": "Visual triage class ONLY for specimens showing dark fusion-crust-like surfaces, regmaglypts, or metallic chondritic appearance.",
        "chemical_formula": None,
        "composition_notes": "Cannot be determined from photography. True meteorites (iron, stony, stony-iron) require nickel/mineral/petrographic verification.",
        "mohs_hardness_min": None,
        "mohs_hardness_max": None,
        "specific_gravity_min": None,
        "specific_gravity_max": None,
        "luster": "Variable (matte dark crust to metallic interior where cut)",
        "streak": "Variable; terrestrial iron oxides often leave red/black streaks",
        "cleavage": "None",
        "fracture": "Variable",
        "crystal_system": "Composite / triage class",
        "color_range": "Dark brown, black, rusty, or metallic gray. Color is not diagnostic.",
        "diagnostic_features": [
            "Thin matte dark crust, thumbprint-like indentations (regmaglypts), or metallic flecks",
            "Note: most dark heavy magnetic rocks on Earth are terrestrial 'meteorwrongs'"
        ],
        "lookalikes": [
            {"name": "Industrial slag", "difference": "Slag commonly contains spherical gas bubbles/vesicles and glassy flow textures."},
            {"name": "Magnetite / Hematite / Basalt", "difference": "Terrestrial iron oxides and desert-varnished basalt frequently mimic fusion crusts."}
        ],
        "verification_notes": "NEVER A METEORITE CONFIRMATION: A camera image cannot confirm extraterrestrial origin, nickel-iron content, Widmanstatten patterns, or chondrules. Expert/laboratory testing is required.",
        "safety_note": "Do not grind or cut suspected meteorites casually—preserving original fusion crust is essential for scientific assessment; wear PPE if handled.",
        "reference_image_path": None,
        "reference_image_source": "pending_sourcing",
        "reference_image_license": "pending_sourcing",
        "reference_image_attribution": "pending_sourcing",
        "content_version": CONTENT_VERSION
    }
]

out = Path("data/specimens.json")
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps({"content_version": CONTENT_VERSION, "specimens": SPECIMENS}, indent=2), encoding="utf-8")
print(f"Wrote {out} with {len(SPECIMENS)} specimens")