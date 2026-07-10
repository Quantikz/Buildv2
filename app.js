// BuildEstimate Nigeria - Professional Building Materials Estimator
// Version 2.5 - Deployment Ready (June 2026)
// Features: Drawing Takeoff + Professional QS Summary + Full Price Control + Nigerian Standards
// Deployment-ready for Vercel / Netlify / GitHub Pages (PWA enabled)

// Current project state
let currentProject = {
    step: 1,
    details: {},
    selectedItems: new Set(),
    itemQuantities: {},
    itemPrices: {},
    includePrices: false,
    paid: false
};

// ==================== PERSISTENCE (localStorage) ====================
const STORAGE_KEY = 'buildestimate_current_project_v2';

function saveToLocalStorage() {
    try {
        const data = {
            step: currentProject.step,
            details: currentProject.details,
            selectedItems: Array.from(currentProject.selectedItems),
            itemPrices: currentProject.itemPrices,
            includePrices: currentProject.includePrices,
            paid: currentProject.paid || false
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
        console.warn('Could not save to localStorage', e);
    }
}

function loadFromLocalStorage() {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (!saved) return false;

        const data = JSON.parse(saved);
        
        currentProject.details = data.details || {};
        currentProject.selectedItems = new Set(data.selectedItems || []);
        currentProject.itemPrices = data.itemPrices || {};
        currentProject.includePrices = data.includePrices || false;
        currentProject.paid = data.paid || false;
        currentProject.step = data.step || 1;

        // Repopulate form if we have details
        if (Object.keys(currentProject.details).length > 0) {
            populateFormFromDetails();
        }
        
        return true;
    } catch (e) {
        console.warn('Could not load from localStorage', e);
        return false;
    }
}

function populateFormFromDetails() {
    const d = currentProject.details;
    if (!d) return;

    const mapping = {
        projectName: d.projectName ?? d.name ?? '',
        customerEmail: d.customerEmail ?? d.email ?? '',
        buildingType: d.buildingType ?? '',
        numUnits: d.numUnits ?? 1,
        location: d.location ?? '',
        plotLength: d.plotLength ?? '',
        plotWidth: d.plotWidth ?? '',
        buildLength: d.buildLength ?? '',
        buildWidth: d.buildWidth ?? '',
        floorHeight: d.floorHeight ?? 3,
        numBedrooms: d.numBedrooms ?? 3,
        numBathrooms: d.numBathrooms ?? 3,
        numKitchens: d.numKitchens ?? 1,
        numExternalDoors: d.numExternalDoors ?? '',
        numInternalDoors: d.numInternalDoors ?? '',
        numWindows: d.numWindows ?? '',
        soilType: d.soilType ?? 'lateritic',
        budgetTier: d.budgetTier ?? 'standard'
    };

    Object.entries(mapping).forEach(([field, value]) => {
        const el = document.getElementById(field);
        if (el && value !== undefined) {
            el.value = value;
        }
    });
}

function clearLocalStorage() {
    localStorage.removeItem(STORAGE_KEY);
}

const CATEGORIES = {};
const ITEM_LABELS = {};
const ITEM_UNITS = {};

// Professional QS Summary Settings
let qsSummarySettings = {
    preliminariesPercent: 10,
    contingencyPercent: 5,
    vatPercent: 7.5,
    profitPercent: 10
};

const PAYMENT_AMOUNT = 1000; // NGN
const PAYSTACK_PUBLIC_KEY = 'pk_live_3a7959f6683db7d51c4ece62831705df0bf0b22e';

function getLocationDisplayValue(value) {
    const labels = {
        lagos: 'Lagos',
        abuja: 'Abuja',
        'port-harcourt': 'Port Harcourt',
        ibadan: 'Ibadan',
        kano: 'Kano',
        'benin-city': 'Benin City',
        enugu: 'Enugu',
        kaduna: 'Kaduna',
        owerri: 'Owerri',
        uyo: 'Uyo',
        jos: 'Jos',
        akure: 'Akure',
        other: 'Other'
    };
    return labels[value] || value || '-';
}

function loadPaystackScript() {
    return new Promise((resolve, reject) => {
        if (typeof window !== 'undefined' && window.PaystackPop) {
            return resolve();
        }

        const existingScript = document.querySelector('script[src="https://js.paystack.co/v1/inline.js"]');
        if (existingScript) {
            if (typeof window.PaystackPop !== 'undefined') {
                return resolve();
            }
            existingScript.addEventListener('load', resolve);
            existingScript.addEventListener('error', () => reject(new Error('Failed to load Paystack script')));
            return;
        }

        const script = document.createElement('script');
        script.src = 'https://js.paystack.co/v1/inline.js';
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error('Failed to load Paystack script'));
        document.head.appendChild(script);
    });
}

const CALCULATIONS = {
    'site-clearing': ({buildLength, buildWidth, numUnits}) => buildLength * buildWidth * numUnits * 1.05,
    'setting-out': () => 1,
    excavation: ({buildLength, buildWidth, numUnits}) => buildLength * buildWidth * numUnits * 0.5,
    blinding: ({buildLength, buildWidth, numUnits}) => buildLength * buildWidth * numUnits * 0.06,
    'foundation-concrete': ({buildLength, buildWidth, numUnits}) => buildLength * buildWidth * numUnits * 0.12,
    'foundation-reinforcement': ({buildLength, buildWidth, numUnits = 1, soilType}) => {
        const base = buildLength * buildWidth * numUnits * 0.45;
        const soil = getSoilFactor(soilType);
        return Math.ceil(base * soil.foundation * 1.08); // 8% waste + laps
    },
    formwork: ({buildLength, buildWidth, numUnits}) => buildLength * buildWidth * numUnits * 1.8,
    dpc: ({buildLength, buildWidth}) => 2 * (buildLength + buildWidth) * 1.05,
    hardcore: ({buildLength, buildWidth, numUnits}) => buildLength * buildWidth * numUnits * 0.12,
    oversite: ({buildLength, buildWidth, numUnits}) => buildLength * buildWidth * numUnits * 0.1,
    termite: ({buildLength, buildWidth}) => 2 * (buildLength + buildWidth) * 0.2,
    // Walls: Gross quantities with optional opening deduction for higher accuracy
    'external-walls': (params) => {
        const { buildLength, buildWidth, floorHeight, numUnits = 1, numExternalDoors = 0, numWindows = 0 } = params;
        const perimeter = 2 * (buildLength + buildWidth);
        let grossBlocks = Math.ceil(perimeter * floorHeight * numUnits / 0.101);

        // Opening deduction if user provided numbers (more accurate)
        if (numExternalDoors || numWindows) {
            const doorArea = (numExternalDoors || 0) * 2.0; // approx 900x2100 + frame
            const windowArea = (numWindows || 0) * 1.5;     // average window
            const deductionBlocks = Math.ceil((doorArea + windowArea) / 0.101);
            grossBlocks = Math.max(10, grossBlocks - deductionBlocks);
        }
        return grossBlocks * 1.07; // 7% waste
    },
    'internal-walls': ({buildLength, buildWidth, floorHeight, numUnits = 1}) => {
        const length = Math.max(buildLength, buildWidth) * 0.7; // typical internal wall length factor
        return Math.ceil(length * floorHeight * numUnits / 0.075) * 1.06;
    },
    'partition-walls': ({buildLength, buildWidth, floorHeight}) => Math.ceil(Math.max(buildLength, buildWidth) * floorHeight / 0.06) * 1.05,
    columns: ({numUnits = 1, numBedrooms = 3}) => Math.max(4, Math.ceil(numUnits * 1.5) + Math.floor(numBedrooms / 2)), // more realistic column count
    'ring-beam': ({buildLength, buildWidth, floorHeight}) => 2 * (buildLength + buildWidth) * 0.25 * (floorHeight > 3 ? 1.1 : 1), // volume with depth
    lintel: ({buildLength, buildWidth, numBedrooms = 3, numBathrooms = 3}) => {
        const openings = 2 * (buildLength + buildWidth) * 0.04 + (numBedrooms + numBathrooms) * 0.8;
        return Math.ceil(openings);
    },
    staircase: ({numUnits = 1, floorHeight = 3}) => numUnits * Math.ceil(floorHeight / 3), // flights per floor height
    'wall-plate': ({buildLength, buildWidth}) => 2 * (buildLength + buildWidth) * 0.2,
    'timber-truss': ({buildLength, buildWidth}) => Math.ceil((buildLength + buildWidth) * 0.55), // king/queen post + rafters
    'steel-truss': ({buildLength, buildWidth}) => Math.ceil((buildLength + buildWidth) * 0.45),
    purlins: ({buildLength, buildWidth}) => Math.ceil((buildLength + buildWidth) * 1.8),
    'aluminium-roofing': ({buildLength, buildWidth}) => Math.ceil(buildLength * buildWidth / 1.4 * 1.08), // area + 8% wastage + sidelaps
    'stone-coated': ({buildLength, buildWidth}) => Math.ceil(buildLength * buildWidth / 1.35 * 1.07),
    'zinc-roofing': ({buildLength, buildWidth}) => Math.ceil(buildLength * buildWidth / 1.5 * 1.1),
    'ridge-caps': ({buildLength, buildWidth}) => Math.max(2, Math.ceil((buildLength + buildWidth) / 1.1)),
    'roofing-nails': ({buildLength, buildWidth}) => Math.ceil(buildLength * buildWidth * 0.15), // ~0.15kg/m² typical
    'ceiling-pvc': ({buildLength, buildWidth}) => buildLength * buildWidth,
    'ceiling-pop': ({buildLength, buildWidth}) => buildLength * buildWidth,
    'ceiling-gypsum': ({buildLength, buildWidth}) => buildLength * buildWidth,
    'fascia-board': ({buildLength, buildWidth}) => 2 * (buildLength + buildWidth) * 0.15,
    'gutters-downpipes': ({buildLength, buildWidth}) => Math.ceil(2 * (buildLength + buildWidth) * 1.05), // perimeter + 5% for joints/falls
    'concrete-bed': ({buildLength, buildWidth}) => buildLength * buildWidth * 0.08,
    screed: ({buildLength, buildWidth}) => buildLength * buildWidth * 0.04,
    'floor-tiles': ({buildLength, buildWidth}) => buildLength * buildWidth * 1.05,
    'tile-adhesive': ({buildLength, buildWidth}) => buildLength * buildWidth / 5,
    'skirting-tiles': ({buildLength, buildWidth}) => 2 * (buildLength + buildWidth),
    terrazzo: ({buildLength, buildWidth}) => buildLength * buildWidth,
    'granite-flooring': ({buildLength, buildWidth}) => buildLength * buildWidth * 1.1,
    'wooden-flooring': ({buildLength, buildWidth}) => buildLength * buildWidth,
    carpet: ({buildLength, buildWidth}) => buildLength * buildWidth,
    'floor-sealant': ({buildLength, buildWidth}) => buildLength * buildWidth / 10,
    'external-doors': (params) => {
        if (params.numExternalDoors) return params.numExternalDoors;
        return Math.max(1, params.numUnits || 1);
    },
    'internal-doors': (params) => {
        if (params.numInternalDoors) return params.numInternalDoors;
        return Math.max(1, (params.numBedrooms || 3) + (params.numBathrooms || 3));
    },
    'door-frames': (params) => {
        if (params.numInternalDoors) return params.numInternalDoors;
        return Math.max(1, (params.numBedrooms || 3) + (params.numBathrooms || 3));
    },
    'door-ironmongery': (params) => {
        if (params.numInternalDoors) return params.numInternalDoors;
        return Math.max(1, (params.numBedrooms || 3) + (params.numBathrooms || 3));
    },
    'sliding-doors': () => 2,
    'aluminium-windows': (params) => {
        if (params.numWindows) return Math.max(2, params.numWindows);
        return Math.max(2, (params.numUnits || 1) * 2);
    },
    'louvre-windows': (params) => {
        if (params.numWindows) return Math.max(1, Math.floor(params.numWindows * 0.3));
        return 2;
    },
    'window-sills': (params) => {
        if (params.numWindows) return params.numWindows;
        return Math.max(2, (params.numUnits || 1) * 2);
    },
    'burglary-proof': (params) => {
        if (params.numWindows) return params.numWindows;
        return Math.max(1, params.numUnits || 1);
    },
    'mosquito-nets': (params) => {
        if (params.numWindows) return Math.max(2, Math.floor(params.numWindows * 0.6));
        return Math.max(1, params.numBedrooms || 3);
    },
    'curtain-rods': (params) => params.numBedrooms || 3,
    blinds: (params) => params.numBedrooms || 3,
    'distribution-board': ({numUnits = 1}) => numUnits, // one per unit/floor typical
    'external-electrical': ({numUnits = 1}) => Math.max(2, numUnits * 2),
    'circuit-breakers': ({numUnits = 1, numBedrooms = 3}) => Math.max(6, numUnits * 4 + Math.ceil(numBedrooms / 1.5)),
    'earth-rod': ({numUnits = 1}) => numUnits,
    'conduit-wiring': ({buildLength, buildWidth, numBedrooms = 3}) => Math.ceil((buildLength + buildWidth) * 0.6 * (numBedrooms > 3 ? 1.15 : 1)),
    'light-fittings': ({numBedrooms = 3, numBathrooms = 3, numUnits = 1}) => Math.max(6, numBedrooms * 1.8 + numBathrooms * 1.5 + numUnits * 2),
    'led-bulbs': ({numBedrooms = 3, numBathrooms = 3, numUnits = 1}) => Math.max(8, numBedrooms * 2.2 + numBathrooms * 1.8 + numUnits * 3),
    'sockets-switches': ({numBedrooms = 3, numBathrooms = 3, numUnits = 1}) => Math.max(12, numBedrooms * 3 + numBathrooms * 2 + numUnits * 4),
    'ceiling-fans': ({numBedrooms}) => Math.max(1, numBedrooms),
    'ac-points': ({numBedrooms}) => Math.max(1, Math.floor(numBedrooms / 2)),
    'ac-units': ({numBedrooms}) => Math.max(1, Math.floor(numBedrooms / 3)),
    chandeliers: ({numBedrooms}) => Math.max(1, Math.floor(numBedrooms / 4)),
    'pendant-lights': ({numBedrooms}) => Math.max(2, Math.floor(numBedrooms / 2)),
    'wall-sconces': ({numBedrooms}) => Math.max(2, Math.floor(numBedrooms / 3)),
    'track-lighting': () => 2,
    'smart-switches': () => 4,
    cctv: () => 1,
    'electric-fence': () => 1,
    'gate-motor': () => 1,
    'solar-system': () => 1,
    'smoke-detectors': ({numBedrooms}) => Math.max(1, Math.ceil(numBedrooms / 2)),
    'water-tank': () => 1,
    'tank-stand': () => 1,
    'booster-pump': () => 1,
    borehole: () => 1,
    'overhead-pipe': ({buildLength, buildWidth}) => buildLength * buildWidth * 0.2,
    'cold-water-pipe': ({buildLength, buildWidth}) => buildLength * buildWidth * 0.3,
    'hot-water-pipe': ({buildLength, buildWidth}) => buildLength * buildWidth * 0.1,
    'waste-pipes': () => 10,
    'pipe-fittings': () => 20,
    valves: () => 10,
    'wc-suites': ({numBathrooms}) => Math.max(1, numBathrooms),
    'wash-basins': ({numBathrooms}) => Math.max(1, numBathrooms),
    showers: ({numBathrooms}) => Math.max(1, numBathrooms),
    baths: ({numBathrooms}) => Math.max(0, numBathrooms - 1),
    'kitchen-sink': ({numKitchens}) => Math.max(1, numKitchens),
    'water-heater': () => 1,
    'septic-tank': ({numBedrooms = 3, numBathrooms = 3}) => {
        const users = (numBedrooms * 2) + (numBathrooms * 1.5);
        return users > 8 ? 2 : 1; // size by users (real QS practice)
    },
    soakaway: ({numBedrooms = 3}) => numBedrooms > 4 ? 2 : 1,
    'kitchen-cabinets': ({numKitchens}) => Math.max(1, numKitchens),
    worktop: ({numKitchens}) => Math.max(1, numKitchens),
    backsplash: ({numKitchens}) => Math.max(1, numKitchens * 2),
    'range-cooker': () => 1,
    'built-in-oven': () => 1,
    'built-in-hob': () => 1,
    'extractor-hood': () => 1,
    microwave: () => 1,
    refrigerator: () => 1,
    dishwasher: () => 1,
    'kitchen-island': () => 1,
    'breakfast-bar': () => 1,
    'external-rendering': ({buildLength, buildWidth}) => buildLength * buildWidth * 0.4,
    'wall-screeding': ({buildLength, buildWidth, floorHeight, numUnits = 1}) => {
        const perimeter = 2 * (buildLength + buildWidth);
        return perimeter * floorHeight * numUnits * 0.9;
    },
    'external-paint': ({buildLength, buildWidth, floorHeight, numUnits = 1}) => {
        const perimeter = 2 * (buildLength + buildWidth);
        return perimeter * floorHeight * numUnits * 1.1;
    },
    'pop-ceiling': ({buildLength, buildWidth, numUnits = 1}) => buildLength * buildWidth * numUnits * 1.05,
    'pvc-ceiling': ({buildLength, buildWidth, numUnits = 1}) => buildLength * buildWidth * numUnits * 1.05,
    'primer': ({buildLength, buildWidth, floorHeight, numUnits = 1}) => {
        const perimeter = 2 * (buildLength + buildWidth);
        return perimeter * floorHeight * numUnits * 0.6;
    },
    'architraves': ({numBedrooms = 3, numBathrooms = 3}) => (numBedrooms + numBathrooms) * 4,
    'wardrobes': ({numBedrooms = 3}) => numBedrooms,
    'shower-cubicle': ({numBathrooms = 2}) => Math.max(1, numBathrooms - 1),
    'bathroom-accessories': ({numBathrooms = 2}) => numBathrooms,
    'wall-tiles': ({numBathrooms = 2, numKitchens = 1}) => (numBathrooms * 8) + (numKitchens * 6),
    'internal-plastering': ({buildLength, buildWidth}) => buildLength * buildWidth * 0.8,
    'emulsion-paint': ({buildLength, buildWidth}) => buildLength * buildWidth * 0.7,
    'gloss-paint': ({buildLength, buildWidth}) => buildLength * buildWidth * 0.2,
    'textured-paint': ({buildLength, buildWidth}) => buildLength * buildWidth * 0.3,
    wallpaper: ({buildLength, buildWidth}) => buildLength * buildWidth * 0.5,
    'wall-panelling': ({buildLength, buildWidth}) => buildLength * buildWidth * 0.25,
    'cornice-coving': ({buildLength, buildWidth}) => 2 * (buildLength + buildWidth) * 0.1,
    'skirting-boards': ({buildLength, buildWidth}) => 2 * (buildLength + buildWidth),
    'dado-rails': ({buildLength, buildWidth}) => 2 * (buildLength + buildWidth),
    'picture-rails': ({buildLength, buildWidth}) => 2 * (buildLength + buildWidth),
    mirrors: ({numBedrooms}) => Math.max(1, numBedrooms),
    curtains: ({numBedrooms}) => Math.max(1, numBedrooms),
    rugs: ({numBedrooms}) => Math.max(1, numBedrooms),
    'artificial-plants': ({numBedrooms}) => Math.max(1, numBedrooms),
    'perimeter-fence': ({plotLength, plotWidth}) => 2 * (plotLength + plotWidth),
    'fence-columns': ({plotLength, plotWidth}) => Math.max(4, Math.ceil(2 * (plotLength + plotWidth) / 5)),
    'fence-coping': ({plotLength, plotWidth}) => 2 * (plotLength + plotWidth),
    'gate-vehicle': () => 1,
    'gate-pedestrian': () => 1,
    'external-paving': ({plotLength, plotWidth}) => plotLength * plotWidth * 0.2,
    driveway: ({plotLength, plotWidth}) => plotLength * plotWidth * 0.15,
    carport: () => 1,
    garage: () => 1,
    'balcony-terrace': ({buildLength, buildWidth}) => buildLength * buildWidth * 0.15,
    'external-lighting': ({buildLength, buildWidth}) => Math.max(2, Math.ceil(buildLength * buildWidth / 12)),
    'swimming-pool': () => 1,
    gazebo: () => 1,
    lawn: ({plotLength, plotWidth}) => Math.max(10, Math.ceil(plotLength * plotWidth * 0.1)),
    'generator-house': () => 1,
    'fire-extinguishers': ({numBedrooms = 3, numUnits = 1}) => Math.max(2, Math.ceil(numBedrooms / 2) + numUnits),
    mirrors: ({numBedrooms = 3, numBathrooms = 3}) => numBedrooms + numBathrooms,
    'water-heater': ({numBathrooms = 3}) => Math.max(1, Math.floor(numBathrooms / 2)),
    'wall-tiles': ({buildLength, buildWidth, numBathrooms = 3, numKitchens = 1}) => (numBathrooms * 8 + numKitchens * 4) * 1.06,
    'lightning-arrestor': ({numUnits = 1}) => numUnits,
    'inspection-chambers': ({numBedrooms = 3}) => Math.max(2, Math.ceil(numBedrooms / 2)),
    'preliminaries': () => 1 // lump sum - site establishment, scaffolding, welfare, plant, etc.
};

// ==================== QS-GRADE CALCULATION HELPERS ====================
/**
 * Soil adjustment factors based on Nigerian geotechnical practice.
 * Affects excavation, foundation works, termite treatment, and hardcore.
 */
function getSoilFactor(soilType) {
    const factors = {
        'lateritic': { excavation: 1.0, foundation: 1.0, termite: 1.0, hardcore: 1.0 },
        'sandy':     { excavation: 0.85, foundation: 0.95, termite: 0.9,  hardcore: 0.9  },
        'clay':      { excavation: 1.3,  foundation: 1.15, termite: 1.1,  hardcore: 1.1  },
        'rocky':     { excavation: 1.6,  foundation: 1.25, termite: 0.8,  hardcore: 0.85 },
        'swampy':    { excavation: 1.8,  foundation: 1.4,  termite: 1.2,  hardcore: 1.25 }
    };
    return factors[soilType] || factors['lateritic'];
}

/**
 * Budget tier affects quality/specification levels.
 * Higher tiers get slightly higher quantities for finishes, electrical, and external works.
 */
function getBudgetMultiplier(budgetTier) {
    const multipliers = {
        'economy':  0.92,
        'standard': 1.0,
        'premium':  1.12,
        'luxury':   1.22
    };
    return multipliers[budgetTier] || 1.0;
}

/**
 * Main calculation engine - improved for professional QS preliminary estimate standards.
 * All formulas follow common Nigerian building practice (gross quantities unless noted).
 * IMPORTANT: This is a PRELIMINARY estimate. Real BOQ requires detailed drawings + site visit.
 */
/**
 * Fallback for any item without specific formula.
 * Still uses reasonable area-based estimate (common in early QS take-off).
 */
const DEFAULT_CALCULATION = ({buildLength, buildWidth}) => Math.max(1, Math.ceil(buildLength * buildWidth * 0.22));

function initializeItemMetadata() {
    document.querySelectorAll('.category-card').forEach(categoryCard => {
        const catName = categoryCard.querySelector('.category-header h3')?.textContent.trim() || 'Uncategorized';
        CATEGORIES[catName] = [];

        categoryCard.querySelectorAll('.item-row').forEach(row => {
            const itemId = row.dataset.item;
            if (!itemId) return;
            CATEGORIES[catName].push(itemId);
            ITEM_LABELS[itemId] = row.querySelector('.item-name')?.textContent.trim() || itemId;
            ITEM_UNITS[itemId] = row.querySelector('.item-unit')?.textContent.trim() || 'each';
        });
    });
}

function attachPriceInputListeners() {
    document.querySelectorAll('.price-input').forEach(input => {
        input.addEventListener('input', () => {
            savePrices();
            generateReview();
        });
    });
}

// Navigation
function startNewProject() {
    document.getElementById('app').scrollIntoView({ behavior: 'smooth' });
    resetProject();
}

function toggleMobileMenu() {
    const navLinks = document.querySelector('.nav-links');
    if (!navLinks) return;
    navLinks.classList.toggle('mobile-open');
}

// Step Management
function goToStep(step) {
    // Validate current step before proceeding
    if (step > currentProject.step && !validateStep(currentProject.step)) {
        return;
    }

    // Update UI
    document.querySelectorAll('.step-content').forEach(el => el.classList.remove('active'));
    document.getElementById(`step-${step}`).classList.add('active');

    // Update progress
    document.querySelectorAll('.step').forEach((el, idx) => {
        el.classList.remove('active', 'completed');
        if (idx + 1 < step) el.classList.add('completed');
        if (idx + 1 === step) el.classList.add('active');
    });

    currentProject.step = step;
    saveToLocalStorage();

    // Special handling for review step
    if (step === 3) {
        generateReview();
    }
}

function validateStep(step) {
    if (step === 1) {
        const required = ['projectName', 'customerEmail', 'buildingType', 'location', 'plotLength', 'plotWidth', 'buildLength', 'buildWidth'];
        for (const field of required) {
            const el = document.getElementById(field);
            if (!el || !el.value) {
                alert('Please fill in all required fields');
                if (el) el.focus();
                return false;
            }
        }

        const email = document.getElementById('customerEmail').value;
        const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailPattern.test(email)) {
            alert('Please enter a valid email address');
            document.getElementById('customerEmail').focus();
            return false;
        }

        saveProjectDetails();
        return true;
    }
    if (step === 2) {
        const selected = document.querySelectorAll('.item-row input:checked');
        if (selected.length === 0) {
            alert('Please select at least one item');
            return false;
        }
        saveSelectedItems();
        return true;
    }
    if (step === 3) {
        savePrices();
        return true;
    }
    return true;
}

function saveProjectDetails() {
    const projectName = document.getElementById('projectName').value;
    const customerEmail = document.getElementById('customerEmail').value;

    currentProject.details = {
        projectName,
        name: projectName,
        customerEmail,
        email: customerEmail,
        buildingType: document.getElementById('buildingType').value,
        numUnits: parseInt(document.getElementById('numUnits').value) || 1,
        location: document.getElementById('location').value,
        plotLength: parseFloat(document.getElementById('plotLength').value) || 0,
        plotWidth: parseFloat(document.getElementById('plotWidth').value) || 0,
        buildLength: parseFloat(document.getElementById('buildLength').value) || 0,
        buildWidth: parseFloat(document.getElementById('buildWidth').value) || 0,
        floorHeight: parseFloat(document.getElementById('floorHeight').value) || 3,
        numBedrooms: parseInt(document.getElementById('numBedrooms').value) || 3,
        numBathrooms: parseInt(document.getElementById('numBathrooms').value) || 3,
        numKitchens: parseInt(document.getElementById('numKitchens').value) || 1,
        numExternalDoors: parseInt(document.getElementById('numExternalDoors').value) || null,
        numInternalDoors: parseInt(document.getElementById('numInternalDoors').value) || null,
        numWindows: parseInt(document.getElementById('numWindows').value) || null,
        soilType: document.getElementById('soilType').value,
        budgetTier: document.getElementById('budgetTier').value
    };
}

// Category Toggle
function toggleCategory(header) {
    const items = header.nextElementSibling;
    const icon = header.querySelector('.fa-chevron-down');

    if (items.classList.contains('collapsed')) {
        items.classList.remove('collapsed');
        icon.style.transform = 'rotate(0deg)';
        header.classList.remove('collapsed');
    } else {
        items.classList.add('collapsed');
        icon.style.transform = 'rotate(-90deg)';
        header.classList.add('collapsed');
    }
}

// Item Selection
function selectAll() {
    document.querySelectorAll('.item-row input[type="checkbox"]').forEach(cb => {
        cb.checked = true;
    });
    updateCategoryCounts();
}

function deselectAll() {
    document.querySelectorAll('.item-row input[type="checkbox"]').forEach(cb => {
        cb.checked = false;
    });
    updateCategoryCounts();
}

function resetDefaults() {
    const buildingType = currentProject.details.buildingType || 'bungalow';
    const defaults = getDefaultsForType(buildingType);

    document.querySelectorAll('.item-row input[type="checkbox"]').forEach(cb => {
        const itemId = cb.closest('.item-row').dataset.item;
        cb.checked = defaults.includes(itemId);
    });
    updateCategoryCounts();
}

function getDefaultsForType(type) {
    const defaults = {
        'bungalow': ['site-clearing','setting-out','excavation','blinding','foundation-concrete','foundation-reinforcement','formwork','dpc','hardcore','oversite','termite','external-walls','internal-walls','ring-beam','lintel','wall-plate','timber-truss','purlins','aluminium-roofing','ridge-caps','roofing-nails','ceiling-pvc','fascia-board','concrete-bed','screed','floor-tiles','tile-adhesive','skirting-tiles','external-doors','internal-doors','door-frames','door-ironmongery','aluminium-windows','window-sills','burglary-proof','mosquito-nets','distribution-board','circuit-breakers','earth-rod','conduit-wiring','light-fittings','led-bulbs','sockets-switches','ceiling-fans','water-tank','tank-stand','booster-pump','overhead-pipe','cold-water-pipe','waste-pipes','pipe-fittings','valves','wc-suites','wash-basins','showers','kitchen-sink','septic-tank','soakaway','kitchen-cabinets','worktop','backsplash','external-rendering','internal-plastering','emulsion-paint','gloss-paint','skirting-boards','perimeter-fence','fence-columns','fence-coping','gate-vehicle','gate-pedestrian','external-paving','generator-house','fire-extinguishers'],
        'duplex': ['site-clearing','setting-out','excavation','blinding','foundation-concrete','foundation-reinforcement','formwork','dpc','hardcore','oversite','termite','external-walls','internal-walls','ring-beam','lintel','staircase','wall-plate','timber-truss','purlins','aluminium-roofing','ridge-caps','roofing-nails','ceiling-pvc','fascia-board','concrete-bed','screed','floor-tiles','tile-adhesive','skirting-tiles','external-doors','internal-doors','door-frames','door-ironmongery','aluminium-windows','window-sills','burglary-proof','mosquito-nets','distribution-board','circuit-breakers','earth-rod','conduit-wiring','light-fittings','led-bulbs','sockets-switches','ceiling-fans','chandeliers','water-tank','tank-stand','booster-pump','overhead-pipe','cold-water-pipe','waste-pipes','pipe-fittings','valves','wc-suites','wash-basins','showers','baths','kitchen-sink','septic-tank','soakaway','kitchen-cabinets','worktop','backsplash','external-rendering','internal-plastering','emulsion-paint','gloss-paint','skirting-boards','perimeter-fence','fence-columns','fence-coping','gate-vehicle','gate-pedestrian','external-paving','generator-house','fire-extinguishers'],
        'maisonette': ['site-clearing','setting-out','excavation','blinding','foundation-concrete','foundation-reinforcement','formwork','dpc','hardcore','oversite','termite','external-walls','internal-walls','columns','ring-beam','lintel','staircase','wall-plate','timber-truss','purlins','aluminium-roofing','ridge-caps','roofing-nails','ceiling-pvc','fascia-board','concrete-bed','screed','floor-tiles','tile-adhesive','skirting-tiles','external-doors','internal-doors','door-frames','door-ironmongery','aluminium-windows','window-sills','burglary-proof','mosquito-nets','distribution-board','circuit-breakers','earth-rod','conduit-wiring','light-fittings','led-bulbs','sockets-switches','ceiling-fans','chandeliers','pendant-lights','water-tank','tank-stand','booster-pump','overhead-pipe','cold-water-pipe','waste-pipes','pipe-fittings','valves','wc-suites','wash-basins','showers','baths','kitchen-sink','septic-tank','soakaway','kitchen-cabinets','worktop','backsplash','external-rendering','internal-plastering','emulsion-paint','gloss-paint','skirting-boards','perimeter-fence','fence-columns','fence-coping','gate-vehicle','gate-pedestrian','external-paving','generator-house','fire-extinguishers'],
        'block-of-flats': ['site-clearing','setting-out','excavation','blinding','foundation-concrete','foundation-reinforcement','formwork','dpc','hardcore','oversite','termite','external-walls','internal-walls','columns','ring-beam','lintel','staircase','wall-plate','timber-truss','purlins','aluminium-roofing','ridge-caps','roofing-nails','ceiling-pvc','fascia-board','concrete-bed','screed','floor-tiles','tile-adhesive','skirting-tiles','external-doors','internal-doors','door-frames','door-ironmongery','aluminium-windows','window-sills','burglary-proof','mosquito-nets','distribution-board','circuit-breakers','earth-rod','conduit-wiring','light-fittings','led-bulbs','sockets-switches','ceiling-fans','water-tank','tank-stand','booster-pump','overhead-pipe','cold-water-pipe','waste-pipes','pipe-fittings','valves','wc-suites','wash-basins','showers','kitchen-sink','septic-tank','soakaway','kitchen-cabinets','worktop','backsplash','external-rendering','internal-plastering','emulsion-paint','gloss-paint','skirting-boards','perimeter-fence','fence-columns','fence-coping','gate-vehicle','gate-pedestrian','external-paving','generator-house','fire-extinguishers'],
        'fence': ['site-clearing','setting-out','excavation','blinding','foundation-concrete','formwork','external-walls','external-rendering','perimeter-fence','fence-columns','fence-coping','gate-vehicle','gate-pedestrian'],
        'gate-house': ['site-clearing','setting-out','excavation','blinding','foundation-concrete','formwork','dpc','external-walls','ring-beam','lintel','wall-plate','timber-truss','purlins','aluminium-roofing','ridge-caps','roofing-nails','ceiling-pvc','fascia-board','concrete-bed','screed','floor-tiles','tile-adhesive','skirting-tiles','external-doors','internal-doors','door-frames','door-ironmongery','aluminium-windows','window-sills','burglary-proof','mosquito-nets','distribution-board','circuit-breakers','earth-rod','conduit-wiring','light-fittings','led-bulbs','sockets-switches','ceiling-fans','water-tank','tank-stand','booster-pump','overhead-pipe','cold-water-pipe','waste-pipes','pipe-fittings','valves','wc-suites','wash-basins','showers','kitchen-sink','septic-tank','soakaway','kitchen-cabinets','worktop','backsplash','external-rendering','internal-plastering','emulsion-paint','gloss-paint','skirting-boards','perimeter-fence','fence-columns','fence-coping','gate-vehicle','gate-pedestrian','external-paving','generator-house','fire-extinguishers'],
        'shop': ['site-clearing','setting-out','excavation','blinding','foundation-concrete','formwork','dpc','external-walls','ring-beam','lintel','wall-plate','timber-truss','purlins','aluminium-roofing','ridge-caps','roofing-nails','ceiling-pvc','fascia-board','concrete-bed','screed','floor-tiles','tile-adhesive','skirting-tiles','external-doors','internal-doors','door-frames','door-ironmongery','aluminium-windows','window-sills','burglary-proof','mosquito-nets','distribution-board','circuit-breakers','earth-rod','conduit-wiring','light-fittings','led-bulbs','sockets-switches','ceiling-fans','water-tank','tank-stand','booster-pump','overhead-pipe','cold-water-pipe','waste-pipes','pipe-fittings','valves','wc-suites','wash-basins','showers','kitchen-sink','septic-tank','soakaway','external-rendering','internal-plastering','emulsion-paint','gloss-paint','skirting-boards','perimeter-fence','fence-columns','fence-coping','gate-vehicle','gate-pedestrian','external-paving','generator-house','fire-extinguishers'],
        'warehouse': ['site-clearing','setting-out','excavation','blinding','foundation-concrete','formwork','dpc','external-walls','ring-beam','lintel','wall-plate','steel-truss','purlins','aluminium-roofing','ridge-caps','roofing-nails','ceiling-pvc','fascia-board','concrete-bed','screed','floor-tiles','tile-adhesive','skirting-tiles','external-doors','internal-doors','door-frames','door-ironmongery','aluminium-windows','window-sills','burglary-proof','mosquito-nets','distribution-board','circuit-breakers','earth-rod','conduit-wiring','light-fittings','led-bulbs','sockets-switches','ceiling-fans','water-tank','tank-stand','booster-pump','overhead-pipe','cold-water-pipe','waste-pipes','pipe-fittings','valves','wc-suites','wash-basins','showers','kitchen-sink','septic-tank','soakaway','external-rendering','internal-plastering','emulsion-paint','gloss-paint','skirting-boards','perimeter-fence','fence-columns','fence-coping','gate-vehicle','gate-pedestrian','external-paving','generator-house','fire-extinguishers']
    };
    return defaults[type] || defaults['bungalow'];
}

function updateCategoryCounts() {
    document.querySelectorAll('.category-card').forEach(card => {
        const checked = card.querySelectorAll('.item-row input:checked').length;
        const total = card.querySelectorAll('.item-row').length;
        const countEl = card.querySelector('.category-count');
        if (countEl) countEl.textContent = `${checked}/${total} selected`;
    });
}

function saveSelectedItems() {
    currentProject.selectedItems.clear();
    document.querySelectorAll('.item-row input:checked').forEach(cb => {
        currentProject.selectedItems.add(cb.closest('.item-row').dataset.item);
    });
    saveToLocalStorage();
}

// Price Management
function togglePriceInput() {
    const showPrices = document.getElementById('showPrices').checked;
    currentProject.includePrices = showPrices;
    document.querySelectorAll('.price-column').forEach(el => {
        el.style.display = showPrices ? 'table-cell' : 'none';
    });
    generateReview();
}

function savePrices() {
    document.querySelectorAll('.price-input').forEach(input => {
        const itemId = input.dataset.item;
        const price = parseFloat(input.value) || 0;
        if (price > 0) {
            currentProject.itemPrices[itemId] = price;
        } else {
            delete currentProject.itemPrices[itemId];
        }
    });
    saveToLocalStorage();
}

// Calculation Engine
function calculateQuantity(itemId, dims, rooms) {
    const calc = CALCULATIONS[itemId] || DEFAULT_CALCULATION;
    const soil = getSoilFactor(dims.soilType);
    const budgetMult = getBudgetMultiplier(dims.budgetTier);

    try {
        let qty = calc(dims, rooms);

        // Apply soil adjustments to relevant items (QS practice)
        if (['excavation', 'foundation-concrete', 'blinding', 'hardcore', 'termite', 'oversite'].includes(itemId)) {
            const factor = soil[itemId === 'termite' ? 'termite' : 
                           (itemId === 'hardcore' ? 'hardcore' : 'excavation')];
            qty = qty * factor;
        }

        // Apply budget tier multiplier to finishes, electrical, external works (higher spec = more quantity/quality)
        const budgetAffected = ['internal-plastering', 'emulsion-paint', 'floor-tiles', 'screed', 
                                'light-fittings', 'led-bulbs', 'sockets-switches', 'ceiling-fans',
                                'external-paving', 'perimeter-fence', 'external-rendering', 'skirting-boards'];
        if (budgetAffected.includes(itemId)) {
            qty = qty * budgetMult;
        }

        return Math.max(1, Math.ceil(qty));
    } catch (e) {
        console.error(`Calculation error for ${itemId}:`, e);
        return 1;
    }
}

function generateReview() {
    const dims = currentProject.details;
    const rooms = {
        bedrooms: dims.numBedrooms,
        bathrooms: dims.numBathrooms,
        kitchens: dims.numKitchens
    };

    currentProject.itemQuantities = {};
    let grandTotal = 0;

    currentProject.selectedItems.forEach(itemId => {
        const qty = calculateQuantity(itemId, dims, rooms);
        currentProject.itemQuantities[itemId] = qty;
    });

    // Calculate grandTotal for summary (always, even if not showing details)
    if (currentProject.includePrices) {
        currentProject.selectedItems.forEach(itemId => {
            const qty = currentProject.itemQuantities[itemId] || 0;
            const price = currentProject.itemPrices[itemId] || 0;
            grandTotal += qty * price;
        });
    }

    const tbody = document.getElementById('reviewTableBody');
    tbody.innerHTML = '';

    const isPaid = currentProject.paid === true;

    // If not paid, show limited view + payment prompt (no quantities leak)
    if (!isPaid) {
        tbody.innerHTML = `
            <tr>
                <td colspan="5" style="text-align:center; padding: 2.5rem 1rem; background: linear-gradient(135deg, #f8faf8 0%, #f0f7f0 100%); border: 2px dashed #1a5f2a; border-radius: 12px;">
                    <div style="max-width: 480px; margin: 0 auto;">
                        <div style="display: inline-flex; align-items: center; justify-content: center; width: 72px; height: 72px; background: #1a5f2a; border-radius: 50%; margin-bottom: 1rem;">
                            <i class="fas fa-lock" style="font-size: 2rem; color: white;"></i>
                        </div>
                        <h3 style="color: #1a5f2a; margin-bottom: 0.5rem; font-size: 1.35rem;">Professional Estimate Locked</h3>
                        <p style="color: #444; margin-bottom: 1.25rem; line-height: 1.5;">Your customized quantity take-off using Nigerian building standards is ready. Pay ₦1,000 to unlock the complete detailed report with accurate quantities, optional pricing, Excel export, and professional PDF.</p>
                        
                        <div style="background: white; border: 1px solid #d4e8d4; border-radius: 8px; padding: 1rem; margin-bottom: 1.25rem; text-align: left; font-size: 0.9rem;">
                            <strong style="color: #1a5f2a;">What you get after payment:</strong><br>
                            <span style="color: #2d8a42;">✓</span> Full detailed Bill of Quantities (all items with accurate specs)<br>
                            <span style="color: #2d8a42;">✓</span> Real QS-grade calculations per Nigerian practice + soil/budget adjustments<br>
                            <span style="color: #2d8a42;">✓</span> Professional PDF report (branded, with methodology &amp; disclaimer)<br>
                            <span style="color: #2d8a42;">✓</span> Excel export ready for contractors, suppliers &amp; banks<br>
                            <span style="color: #2d8a42;">✓</span> 30-day access for revisions
                        </div>

                        <button class="btn-pay" onclick="showPaymentModal()" style="padding: 1rem 2.8rem; font-size: 1.1rem; width: 100%; max-width: 320px;">
                            <i class="fas fa-credit-card"></i> Pay ₦1,000 &amp; Unlock Full Report
                        </button>
                        <p style="margin-top: 1rem; font-size: 0.8rem; color: #777;">Secure payment via Paystack • Your project is saved automatically</p>
                    </div>
                </td>
            </tr>
        `;
        document.getElementById('costChartContainer').style.display = 'none';
        const excelBtn = document.querySelector('.step-actions .btn-sm');
        if (excelBtn) excelBtn.style.display = 'none';
        return;
    }

    // If paid, show full detailed table (normal flow)
    // Also ensure Excel button is visible
    const excelBtn = document.querySelector('.step-actions .btn-sm');
    if (excelBtn) excelBtn.style.display = '';

    Object.keys(CATEGORIES).forEach(catName => {
        const catItems = CATEGORIES[catName];
        let hasItems = false;
        let catRows = '';
        let catSubtotal = 0;

        catItems.forEach(itemId => {
            if (!currentProject.selectedItems.has(itemId)) return;

            const qty = currentProject.itemQuantities[itemId] || 0;
            const price = currentProject.includePrices ? (currentProject.itemPrices[itemId] || 0) : 0;
            const total = qty * price;
            catSubtotal += total;

            if (qty > 0) {
                hasItems = true;
                catRows += `
                    <tr>
                        <td>${ITEM_LABELS[itemId] || itemId}</td>
                        <td>${qty}</td>
                        <td>${ITEM_UNITS[itemId] || 'each'}</td>
                        ${currentProject.includePrices ? `
                            <td><input class="price-input" type="number" min="0" step="0.01" data-item="${itemId}" value="${price || ''}" /></td>
                            <td>₦${total.toLocaleString()}</td>
                        ` : ''}
                    </tr>
                `;
            }
        });

        if (hasItems) {
            tbody.innerHTML += `
                <tr class="section-header">
                    <td colspan="${currentProject.includePrices ? 5 : 3}">${catName}</td>
                </tr>
                ${catRows}
            `;
            grandTotal += catSubtotal;
        }
    });

    if (currentProject.includePrices) {
        tbody.innerHTML += `
            <tr class="total-row">
                <td colspan="4">GRAND TOTAL</td>
                <td>₦${grandTotal.toLocaleString()}</td>
            </tr>
        `;
    }

    document.getElementById('reviewProjectName').textContent = dims.name || '-';
    document.getElementById('reviewBuildingType').textContent = dims.buildingType || '-';
    document.getElementById('reviewLocation').textContent = getLocationDisplayValue(dims.location);
    document.getElementById('reviewBuildingSize').textContent = `${dims.buildLength}m × ${dims.buildWidth}m`;
    document.getElementById('summaryItems').textContent = currentProject.selectedItems.size;
    const isPaid2 = currentProject.paid === true;
    if (!isPaid2) {
        document.getElementById('summaryTotal').textContent = 'Pay ₦1,000 to unlock';
        document.getElementById('summaryTotal').style.color = '#e76f51';
    } else {
        document.getElementById('summaryTotal').textContent = currentProject.includePrices ? `₦${grandTotal.toLocaleString()}` : 'Quantity Only';
        document.getElementById('summaryTotal').style.color = '';
    }

    if (currentProject.includePrices) {
        attachPriceInputListeners();
        renderCostPieChart();
        updateQSSummary(); // Professional QS Summary
        
        // Show price instruction
        const instruction = document.querySelector('.estimate-table > div[style*="background: #f0fdf4"]');
        if (instruction) instruction.style.display = 'block';
    } else {
        document.getElementById('costChartContainer').style.display = 'none';
        const qsSection = document.getElementById('qsSummarySection');
        if (qsSection) qsSection.style.display = 'none';
        
        // Hide price instruction
        const instruction = document.querySelector('.estimate-table > div[style*="background: #f0fdf4"]');
        if (instruction) instruction.style.display = 'none';
    }

    // Allow manual quantity editing after payment for highest accuracy
    if (isPaid) {
        makeQuantitiesEditable();
    }
}

// ==================== COST PIE CHART ====================
let costChartInstance = null;

function renderCostPieChart() {
    const container = document.getElementById('costChartContainer');
    const canvas = document.getElementById('costPieChart');
    if (!container || !canvas || !currentProject.includePrices) return;

    container.style.display = 'block';

    // Aggregate cost by category
    const categoryCosts = {};
    Object.keys(CATEGORIES).forEach(catName => {
        let catTotal = 0;
        CATEGORIES[catName].forEach(itemId => {
            if (currentProject.selectedItems.has(itemId)) {
                const qty = currentProject.itemQuantities[itemId] || 0;
                const price = currentProject.itemPrices[itemId] || 0;
                catTotal += qty * price;
            }
        });
        if (catTotal > 0) categoryCosts[catName] = catTotal;
    });

    const labels = Object.keys(categoryCosts);
    const data = Object.values(categoryCosts);
    const colors = ['#1a5f2a', '#2d8a42', '#f4a261', '#e76f51', '#264653', '#e9c46a', '#457b9d', '#a8dadc', '#f1faee', '#e63946'];

    if (costChartInstance) {
        costChartInstance.destroy();
    }

    costChartInstance = new Chart(canvas, {
        type: 'pie',
        data: {
            labels: labels,
            datasets: [{
                data: data,
                backgroundColor: colors.slice(0, labels.length),
                borderColor: '#fff',
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'right',
                    labels: { font: { size: 11 } }
                },
                tooltip: {
                    callbacks: {
                        label: (ctx) => `${ctx.label}: ₦${ctx.raw.toLocaleString()}`
                    }
                }
            }
        }
    });
}


// Payment
function showPaymentModal() {
    document.getElementById('paymentModal').classList.add('active');
}

function closePaymentModal() {
    document.getElementById('paymentModal').classList.remove('active');
}

function processPayment() {
    savePrices();

    if (!PAYSTACK_PUBLIC_KEY || PAYSTACK_PUBLIC_KEY.includes('REPLACE_WITH_YOUR_PUBLIC_KEY')) {
        alert('Please set your Paystack public key in js/app.js before processing payment.');
        return;
    }

    if (!currentProject.details.email) {
        alert('Please provide a valid customer email before payment.');
        return;
    }

    const startPayment = () => {
        if (typeof PaystackPop === 'undefined') {
            alert('Paystack is not ready yet. Please wait a moment and try again.');
            return;
        }

        const handler = PaystackPop.setup({
            key: PAYSTACK_PUBLIC_KEY,
            email: currentProject.details.email,
            amount: PAYMENT_AMOUNT * 100,
            currency: 'NGN',
            ref: 'BE' + Date.now(),
            metadata: {
                custom_fields: [
                    {
                        display_name: 'Project Name',
                        variable_name: 'project_name',
                        value: currentProject.details.name
                    }
                ]
            },
            callback: function(response) {
                closePaymentModal();
                currentProject.paid = true;
                saveToLocalStorage();
                alert('Payment successful! Reference: ' + response.reference);
                generateReview(); // Refresh to show full details now that paid
                downloadReport(); // Professional PDF
            },
            onClose: function() {
                alert('Payment cancelled.');
            }
        });

        handler.openIframe();
    };

    if (typeof PaystackPop === 'undefined') {
        loadPaystackScript()
            .then(startPayment)
            .catch(err => {
                console.error('Paystack load error:', err);
                alert('Unable to load Paystack payment system. Please refresh the page and try again.');
            });
        return;
    }

    startPayment();
}

function downloadReport() {
    // Professional PDF using jsPDF (much better than print)
    generateProfessionalPDF();
}

// ==================== PROFESSIONAL PDF REPORT (jsPDF) ====================
function generateProfessionalPDF() {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    const dims = currentProject.details;
    const date = new Date().toLocaleDateString('en-NG', { year: 'numeric', month: 'long', day: 'numeric' });

    // Header
    doc.setFillColor(26, 95, 42); // Primary green
    doc.rect(0, 0, 210, 28, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(18);
    doc.text('BuildEstimate Nigeria', 105, 12, { align: 'center' });
    doc.setFontSize(11);
    doc.text('Professional Building Materials Quantity Estimate', 105, 19, { align: 'center' });
    doc.setFontSize(9);
    doc.text(`Date: ${date}  |  Ref: BE-${Date.now().toString().slice(-8)}`, 105, 25, { align: 'center' });

    // Project Info Box
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(11);
    doc.setDrawColor(26, 95, 42);
    doc.setFillColor(245, 250, 245);
    doc.roundedRect(15, 33, 180, 38, 3, 3, 'FD');

    doc.setFontSize(10);
    doc.text(`Project: ${dims.name || 'N/A'}`, 20, 40);
    doc.text(`Type: ${dims.buildingType || 'N/A'}  |  Location: ${getLocationDisplayValue(dims.location)}`, 20, 46);
    doc.text(`Building Size: ${dims.buildLength}m × ${dims.buildWidth}m   |   Plot: ${dims.plotLength}m × ${dims.plotWidth}m`, 20, 52);
    doc.text(`Bedrooms: ${dims.numBedrooms}  •  Bathrooms: ${dims.numBathrooms}  •  Kitchens: ${dims.numKitchens}  •  Soil: ${dims.soilType || 'lateritic'}  •  Tier: ${dims.budgetTier || 'standard'}`, 20, 58);
    doc.text(`Total Items Selected: ${currentProject.selectedItems.size}`, 20, 64);

    // Methodology note
    doc.setFontSize(8);
    doc.setTextColor(80, 80, 80);
    doc.text('Methodology: Preliminary estimate using standard Nigerian QS practice (gross quantities, common constants). Not a substitute for detailed BOQ by registered Quantity Surveyor.', 15, 75);

    // Table data
    let yPos = 82;
    const tableData = [];
    let grandTotal = 0;

    Object.keys(CATEGORIES).forEach(catName => {
        const catItems = CATEGORIES[catName];
        let catSubtotal = 0;
        let catRows = [];

        catItems.forEach(itemId => {
            if (currentProject.selectedItems.has(itemId)) {
                const qty = currentProject.itemQuantities[itemId] || 0;
                if (qty <= 0) return;

                const price = currentProject.includePrices ? (currentProject.itemPrices[itemId] || 0) : 0;
                const total = qty * price;
                catSubtotal += total;

                catRows.push([
                    ITEM_LABELS[itemId] || itemId,
                    qty.toLocaleString(),
                    ITEM_UNITS[itemId] || 'each',
                    currentProject.includePrices ? `₦${price.toLocaleString()}` : '-',
                    currentProject.includePrices ? `₦${total.toLocaleString()}` : '-'
                ]);
            }
        });

        if (catRows.length > 0) {
            // Category header row
            tableData.push([{ content: catName.toUpperCase(), colSpan: 5, styles: { fillColor: [232, 245, 233], textColor: [26, 95, 42], fontStyle: 'bold' } }]);
            catRows.forEach(r => tableData.push(r));
            grandTotal += catSubtotal;
        }
    });

    // Generate table
    doc.autoTable({
        startY: yPos,
        head: [['Item / Description', 'Quantity', 'Unit', 'Rate (₦)', 'Amount (₦)']],
        body: tableData,
        theme: 'grid',
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: [26, 95, 42], textColor: 255, fontStyle: 'bold' },
        columnStyles: {
            0: { cellWidth: 75 },
            1: { cellWidth: 25, halign: 'right' },
            2: { cellWidth: 22 },
            3: { cellWidth: 30, halign: 'right' },
            4: { cellWidth: 30, halign: 'right' }
        },
        didDrawPage: function (data) {
            // Footer on each page
            doc.setFontSize(7);
            doc.setTextColor(100);
            doc.text('BuildEstimate Nigeria • Preliminary Estimate • Verify with registered QS before tender', 105, 290, { align: 'center' });
        }
    });

    // Grand Total
    const finalY = doc.lastAutoTable.finalY + 8;
    doc.setFillColor(26, 95, 42);
    doc.rect(15, finalY, 180, 10, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(11);
    doc.text(`GRAND TOTAL${currentProject.includePrices ? '' : ' (Quantities Only)'}`, 20, finalY + 7);
    if (currentProject.includePrices) {
        doc.text(`₦${grandTotal.toLocaleString()}`, 190, finalY + 7, { align: 'right' });
    }

    // Disclaimer
    doc.setTextColor(60, 60, 60);
    doc.setFontSize(7);
    doc.text('DISCLAIMER: This is an AI-assisted preliminary material take-off for budgeting and planning purposes only. It does not constitute a professional Bill of Quantities (BOQ).', 15, finalY + 18);
    doc.text('Actual quantities may vary based on detailed architectural/structural drawings, site conditions, and design changes. Always engage a registered Quantity Surveyor (NIQS) for accurate tender documentation.', 15, finalY + 23);

    // Save
    const filename = `BuildEstimate_${(dims.name || 'Project').replace(/[^a-z0-9]/gi, '_')}_${new Date().toISOString().slice(0,10)}.pdf`;
    doc.save(filename);
}

// ==================== EXCEL EXPORT (SheetJS) ====================
function exportToExcel() {
    const dims = currentProject.details;
    const wb = XLSX.utils.book_new();
    
    // Summary sheet
    const summaryData = [
        ['BuildEstimate Nigeria - Professional Material Estimate'],
        [''],
        ['Project Name', dims.name || ''],
        ['Building Type', dims.buildingType || ''],
        ['Location', getLocationDisplayValue(dims.location)],
        ['Building Dimensions', `${dims.buildLength}m × ${dims.buildWidth}m`],
        ['Plot Size', `${dims.plotLength}m × ${dims.plotWidth}m`],
        ['Bedrooms / Bathrooms / Kitchens', `${dims.numBedrooms} / ${dims.numBathrooms} / ${dims.numKitchens}`],
        ['Soil Type', dims.soilType || 'lateritic'],
        ['Budget Tier', dims.budgetTier || 'standard'],
        ['Date Generated', new Date().toLocaleDateString('en-NG')],
        ['Total Items', currentProject.selectedItems.size],
        [''],
        ['Note: This is a preliminary estimate. Engage a registered QS for detailed BOQ.']
    ];
    
    const wsSummary = XLSX.utils.aoa_to_sheet(summaryData);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Project Summary');

    // BOQ Data sheet
    const boqData = [['Category', 'Item', 'Quantity', 'Unit', 'Rate (₦)', 'Amount (₦)']];
    let grandTotal = 0;

    Object.keys(CATEGORIES).forEach(catName => {
        const catItems = CATEGORIES[catName];
        catItems.forEach(itemId => {
            if (currentProject.selectedItems.has(itemId)) {
                const qty = currentProject.itemQuantities[itemId] || 0;
                if (qty <= 0) return;
                const price = currentProject.includePrices ? (currentProject.itemPrices[itemId] || 0) : 0;
                const total = qty * price;
                grandTotal += total;

                boqData.push([
                    catName,
                    ITEM_LABELS[itemId] || itemId,
                    qty,
                    ITEM_UNITS[itemId] || 'each',
                    currentProject.includePrices ? price : '',
                    currentProject.includePrices ? total : ''
                ]);
            }
        });
    });

    if (currentProject.includePrices) {
        boqData.push(['', 'GRAND TOTAL', '', '', '', grandTotal]);
    }

    const wsBOQ = XLSX.utils.aoa_to_sheet(boqData);
    XLSX.utils.book_append_sheet(wb, wsBOQ, 'BOQ - Quantities');

    // Professional QS Summary Sheet
    if (currentProject.includePrices) {
        const prelim = grandTotal * (qsSummarySettings.preliminariesPercent / 100);
        const cont = grandTotal * (qsSummarySettings.contingencyPercent / 100);
        const intermediate = grandTotal + prelim + cont;
        const vat = intermediate * (qsSummarySettings.vatPercent / 100);
        const profit = intermediate * (qsSummarySettings.profitPercent / 100);
        const finalTotal = intermediate + vat + profit;

        const qsData = [
            ['Professional QS Summary'],
            [''],
            ['Description', 'Percentage', 'Amount (₦)'],
            ['Subtotal (BOQ Items)', '', grandTotal],
            ['Preliminaries', `${qsSummarySettings.preliminariesPercent}%`, prelim],
            ['Contingency', `${qsSummarySettings.contingencyPercent}%`, cont],
            ['Subtotal + Prelim + Contingency', '', intermediate],
            ['VAT', `${qsSummarySettings.vatPercent}%`, vat],
            ['Profit / Markup', `${qsSummarySettings.profitPercent}%`, profit],
            [''],
            ['GRAND TOTAL', '', finalTotal]
        ];

        const wsQS = XLSX.utils.aoa_to_sheet(qsData);
        XLSX.utils.book_append_sheet(wb, wsQS, 'QS Summary');
    }

    // Download
    const filename = `BuildEstimate_BOQ_${(dims.name || 'Project').replace(/[^a-z0-9]/gi, '_')}.xlsx`;
    XLSX.writeFile(wb, filename);
}


function generateReportHTML() {
    const dims = currentProject.details;
    const date = new Date().toLocaleDateString('en-NG');

    let itemsHTML = '';
    let grandTotal = 0;
    let subtotal = 0;

    Object.keys(CATEGORIES).forEach(catName => {
        const catItems = CATEGORIES[catName];
        let hasItems = false;
        let catRows = '';
        let catSubtotal = 0;

        catItems.forEach(itemId => {
            if (currentProject.selectedItems.has(itemId)) {
                const qty = currentProject.itemQuantities[itemId] || 0;
                const price = currentProject.includePrices ? (currentProject.itemPrices[itemId] || 0) : 0;
                const total = qty * price;
                catSubtotal += total;
                subtotal += total;

                if (qty > 0) {
                    hasItems = true;
                    catRows += `
                        <tr>
                            <td>${ITEM_LABELS[itemId] || itemId}</td>
                            <td>${qty}</td>
                            <td>${ITEM_UNITS[itemId] || 'each'}</td>
                            ${currentProject.includePrices ? `
                                <td style="text-align:right">₦${price.toLocaleString()}</td>
                                <td style="text-align:right">₦${total.toLocaleString()}</td>
                            ` : ''}
                        </tr>
                    `;
                }
            }
        });

        if (hasItems) {
            grandTotal += catSubtotal;
            itemsHTML += `
                <tr style="background:#e8f5e9;font-weight:bold">
                    <td colspan="${currentProject.includePrices ? 5 : 3}">${catName}</td>
                </tr>
                ${catRows}
            `;
        }
    });

    // Professional QS Summary for PDF
    let qsSummaryHTML = '';
    if (currentProject.includePrices) {
        const prelim = subtotal * (qsSummarySettings.preliminariesPercent / 100);
        const cont = subtotal * (qsSummarySettings.contingencyPercent / 100);
        const intermediate = subtotal + prelim + cont;
        const vat = intermediate * (qsSummarySettings.vatPercent / 100);
        const profit = intermediate * (qsSummarySettings.profitPercent / 100);
        const finalTotal = intermediate + vat + profit;

        qsSummaryHTML = `
            <div style="margin-top: 2rem; border-top: 2px solid #1a5f2a; padding-top: 1rem;">
                <h3 style="color:#1a5f2a; margin-bottom:1rem;">Professional QS Summary</h3>
                <table style="width:100%; border-collapse: collapse; font-size: 0.95rem;">
                    <tr><td style="padding:6px 0;">Subtotal (BOQ Items)</td><td style="text-align:right; font-weight:600;">₦${subtotal.toLocaleString()}</td></tr>
                    <tr><td style="padding:6px 0; color:#555;">Preliminaries (${qsSummarySettings.preliminariesPercent}%)</td><td style="text-align:right;">₦${prelim.toLocaleString()}</td></tr>
                    <tr><td style="padding:6px 0; color:#555;">Contingency (${qsSummarySettings.contingencyPercent}%)</td><td style="text-align:right;">₦${cont.toLocaleString()}</td></tr>
                    <tr style="font-weight:600;"><td style="padding:8px 0;">Subtotal + Prelim + Contingency</td><td style="text-align:right;">₦${intermediate.toLocaleString()}</td></tr>
                    <tr><td style="padding:6px 0; color:#555;">VAT (${qsSummarySettings.vatPercent}%)</td><td style="text-align:right;">₦${vat.toLocaleString()}</td></tr>
                    <tr><td style="padding:6px 0; color:#555;">Profit / Markup (${qsSummarySettings.profitPercent}%)</td><td style="text-align:right;">₦${profit.toLocaleString()}</td></tr>
                    <tr style="font-size:1.1rem; font-weight:700; color:#1a5f2a; border-top:2px solid #1a5f2a;">
                        <td style="padding-top:10px;">GRAND TOTAL</td>
                        <td style="text-align:right; padding-top:10px;">₦${finalTotal.toLocaleString()}</td>
                    </tr>
                </table>
            </div>
        `;
    }

    return `
        <!DOCTYPE html>
        <html>
        <head>
            <title>BuildEstimate Report - ${dims.name}</title>
            <style>
                body { font-family: Arial, sans-serif; margin: 40px; }
                .header { text-align: center; border-bottom: 3px solid #1a5f2a; padding-bottom: 20px; margin-bottom: 30px; }
                .header h1 { color: #1a5f2a; margin: 0; }
                .header p { color: #666; margin: 5px 0; }
                .project-info { background: #f5f5f5; padding: 20px; margin-bottom: 30px; border-radius: 8px; }
                .project-info h3 { margin-top: 0; color: #1a5f2a; }
                table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
                th { background: #1a5f2a; color: white; padding: 12px; text-align: left; }
                td { padding: 10px; border-bottom: 1px solid #ddd; }
                .total-row { background: #1a5f2a; color: white; font-weight: bold; font-size: 1.1em; }
                .footer { margin-top: 40px; text-align: center; color: #666; font-size: 0.9em; border-top: 1px solid #ddd; padding-top: 20px; }
            </style>
        </head>
        <body>
            <div class="header">
                <h1>BuildEstimate Nigeria</h1>
                <p>Professional Building Materials Estimate</p>
                <p>Date: ${date}</p>
            </div>

            <div class="project-info">
                <h3>Project Details</h3>
                <p><strong>Name:</strong> ${dims.name}</p>
                <p><strong>Type:</strong> ${dims.buildingType}</p>
                <p><strong>Location:</strong> ${getLocationDisplayValue(dims.location)}</p>
                <p><strong>Dimensions:</strong> ${dims.buildLength}m × ${dims.buildWidth}m</p>
                <p><strong>Plot:</strong> ${dims.plotLength}m × ${dims.plotWidth}m</p>
                <p><strong>Bedrooms:</strong> ${dims.numBedrooms} | <strong>Bathrooms:</strong> ${dims.numBathrooms} | <strong>Kitchens:</strong> ${dims.numKitchens}</p>
            </div>

            <table>
                <thead>
                    <tr>
                        <th>Item</th>
                        <th>Quantity</th>
                        <th>Unit</th>
                        ${currentProject.includePrices ? '<th>Price/Unit</th><th>Total</th>' : ''}
                    </tr>
                </thead>
                <tbody>
                    ${itemsHTML}
                </tbody>
            </table>

            ${qsSummaryHTML}

            <div class="footer">
                <p>Generated by BuildEstimate Nigeria • Professional QS-Grade Estimate</p>
                <p>This estimate follows Nigerian building standards. Final verification by a qualified Quantity Surveyor is recommended.</p>
            </div>
        </body>
        </html>
    `;
}

function resetProject() {
    currentProject = {
        step: 1,
        details: {},
        selectedItems: new Set(),
        itemQuantities: {},
        itemPrices: {},
        includePrices: false,
        paid: false
    };
    clearLocalStorage();

    // Reset form
    document.querySelectorAll('input, select').forEach(el => {
        if (el.type === 'checkbox') el.checked = false;
        else if (el.type !== 'button') el.value = '';
    });

    // Reset defaults
    document.getElementById('floorHeight').value = '3';
    document.getElementById('numUnits').value = '1';
    document.getElementById('numBedrooms').value = '3';
    document.getElementById('numBathrooms').value = '3';
    document.getElementById('numKitchens').value = '1';
    document.getElementById('showPrices').checked = false;
    document.querySelectorAll('.price-column').forEach(el => {
        el.style.display = 'none';
    });

    // Reset steps
    goToStep(1);
}

// Initialize
document.addEventListener('DOMContentLoaded', function() {
    initializeItemMetadata();
    updateCategoryCounts();

    // Preload Paystack script before payment button is clicked
    loadPaystackScript().catch(err => {
        console.error('Paystack load error:', err);
    });

    // Add event listeners to checkboxes for count updates
    document.querySelectorAll('.item-row input[type="checkbox"]').forEach(cb => {
        cb.addEventListener('change', updateCategoryCounts);
    });

    // Building type change handler
    document.getElementById('buildingType').addEventListener('change', function() {
        if (this.value) {
            resetDefaults();
        }
    });

    // Try to restore previous session
    const hasSaved = loadFromLocalStorage();
    if (hasSaved && currentProject.details && currentProject.details.name) {
        // Show subtle indicator that draft was loaded
        setTimeout(() => {
            const notice = document.createElement('div');
            notice.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:#1a5f2a;color:white;padding:8px 20px;border-radius:20px;font-size:0.85rem;box-shadow:0 4px 12px rgba(0,0,0,0.2);z-index:9999;';
            notice.innerHTML = `📁 Draft restored: <strong>${currentProject.details.name}</strong> <button onclick="this.parentElement.remove()" style="background:none;border:none;color:#fff;margin-left:10px;cursor:pointer;">×</button>`;
            document.body.appendChild(notice);
            setTimeout(() => notice.remove(), 6000);
        }, 1200);
    }

    // Register PWA Service Worker
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('./sw.js')
            .then(() => console.log('BuildEstimate PWA ready'))
            .catch(err => console.log('SW registration failed (normal in some environments)', err));
    }
});

// ==================== MANUAL QUANTITY OVERRIDE ====================
function makeQuantitiesEditable() {
    const tbody = document.getElementById('reviewTableBody');
    if (!tbody) return;

    tbody.querySelectorAll('tr').forEach(row => {
        const qtyCell = row.querySelector('td:nth-child(2)');
        if (!qtyCell) return;

        const currentQty = parseInt(qtyCell.textContent) || 0;
        const itemNameCell = row.querySelector('td:first-child');
        if (!itemNameCell) return;

        // Find itemId from the row (we can use a data attribute or match by name)
        // For simplicity, we'll store itemId on the row when generating table
        const itemId = row.dataset.itemId;
        if (!itemId) return;

        qtyCell.innerHTML = `
            <input type="number" class="qty-override" data-item="${itemId}" 
                   value="${currentQty}" min="0" style="width: 90px; padding: 4px; text-align: right; border: 1px solid #ccc; border-radius: 4px;">
        `;

        const input = qtyCell.querySelector('.qty-override');
        input.addEventListener('change', () => {
            const newQty = parseInt(input.value) || 0;
            currentProject.itemQuantities[itemId] = newQty;
            saveToLocalStorage();
            
            // Recalculate totals if prices are shown
            if (currentProject.includePrices) {
                generateReview();
            }
        });
    });
}


// Close modal on overlay click
document.addEventListener('click', function(e) {
    if (e.target.classList.contains('modal-overlay')) {
        closePaymentModal();
    }
});

// ==================== DRAWING TAKEOFF (PDF.js + Canvas) ====================
let pdfDoc = null;
let currentPageNum = 1;
let scale = 1.5;
let userScale = null;
let measurements = [];           // Current page measurements
let pageMeasurements = {};       // { pageNum: [measurements] }
let currentTool = null;
let isDrawing = false;
let startX, startY;

function openTakeoffModal() {
    document.getElementById('takeoffModal').classList.add('active');
    measurements = [];
    pageMeasurements = {};
    updateMeasurementsList();
}

function closeTakeoffModal() {
    document.getElementById('takeoffModal').classList.remove('active');
}

async function loadPDF() {
    const fileInput = document.getElementById('pdfUpload');
    if (!fileInput.files.length) {
        alert('Please select a PDF file first.');
        return;
    }

    const file = fileInput.files[0];
    const fileReader = new FileReader();

    fileReader.onload = async function() {
        const typedarray = new Uint8Array(this.result);
        
        // Load PDF
        pdfDoc = await pdfjsLib.getDocument(typedarray).promise;
        
        document.getElementById('totalPages').textContent = pdfDoc.numPages;
        currentPageNum = 1;
        
        await renderPage(currentPageNum);
    };
    
    fileReader.readAsArrayBuffer(file);
}

async function renderPage(pageNum) {
    if (!pdfDoc) return;

    currentPageNum = pageNum;
    
    // Load measurements for this page
    measurements = pageMeasurements[pageNum] || [];

    const page = await pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: scale });

    const canvas = document.getElementById('pdfCanvas');
    const context = canvas.getContext('2d');
    
    canvas.height = viewport.height;
    canvas.width = viewport.width;

    const renderContext = {
        canvasContext: context,
        viewport: viewport
    };
    
    await page.render(renderContext).promise;
    
    document.getElementById('currentPage').textContent = pageNum;
    document.getElementById('totalPages').textContent = pdfDoc.numPages;
    
    setupOverlayCanvas();
    updateMeasurementsList();
}

function setupOverlayCanvas() {
    const pdfCanvas = document.getElementById('pdfCanvas');
    const overlay = document.getElementById('overlayCanvas');
    
    overlay.width = pdfCanvas.width;
    overlay.height = pdfCanvas.height;
    overlay.style.pointerEvents = 'auto';

    const ctx = overlay.getContext('2d');
    ctx.strokeStyle = '#e76f51';
    ctx.lineWidth = 2;

    // Mouse events for measurement
    overlay.onmousedown = startDraw;
    overlay.onmousemove = draw;
    overlay.onmouseup = endDraw;
    overlay.onmouseleave = endDraw;
}

function startDraw(e) {
    if (!currentTool) return;
    
    isDrawing = true;
    const rect = e.target.getBoundingClientRect();
    startX = e.clientX - rect.left;
    startY = e.clientY - rect.top;
}

function draw(e) {
    if (!isDrawing || !currentTool) return;

    const overlay = document.getElementById('overlayCanvas');
    const ctx = overlay.getContext('2d');
    const rect = overlay.getBoundingClientRect();
    const currentX = e.clientX - rect.left;
    const currentY = e.clientY - rect.top;

    ctx.clearRect(0, 0, overlay.width, overlay.height);

    if (currentTool === 'line') {
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(currentX, currentY);
        ctx.stroke();
    } 
    else if (currentTool === 'area') {
        ctx.beginPath();
        ctx.rect(startX, startY, currentX - startX, currentY - startY);
        ctx.stroke();
    }
}

function endDraw(e) {
    if (!isDrawing || !currentTool) return;
    isDrawing = false;

    const overlay = document.getElementById('overlayCanvas');
    const ctx = overlay.getContext('2d');
    const rect = overlay.getBoundingClientRect();
    const endX = e.clientX - rect.left;
    const endY = e.clientY - rect.top;

    let value = 0;
    let unit = '';
    let measurementType = '';

    if (currentTool === 'line') {
        const dx = endX - startX;
        const dy = endY - startY;
        const pixelDistance = Math.sqrt(dx*dx + dy*dy);
        
        if (userScale) {
            value = (pixelDistance / userScale.pixelDistance) * userScale.realMeters;
            unit = 'm';
        } else {
            value = pixelDistance.toFixed(0);
            unit = 'px (set scale)';
        }
        measurementType = 'Length';
    } 
    else if (currentTool === 'rectangle') {
        const width = Math.abs(endX - startX);
        const height = Math.abs(endY - startY);
        const pixelArea = width * height;

        if (userScale) {
            const realArea = (pixelArea / (userScale.pixelDistance ** 2)) * (userScale.realMeters ** 2);
            value = realArea.toFixed(2);
            unit = 'm²';
        } else {
            value = pixelArea.toFixed(0);
            unit = 'px² (set scale)';
        }
        measurementType = 'Area';
    }

    if (measurementType) {
        const newMeasurement = {
            type: measurementType,
            value: value,
            unit: unit,
            timestamp: Date.now()
        };
        measurements.push(newMeasurement);
        
        // Save to page-specific storage
        if (!pageMeasurements[currentPageNum]) pageMeasurements[currentPageNum] = [];
        pageMeasurements[currentPageNum].push(newMeasurement);
        
        updateMeasurementsList();
    }

    currentTool = null;
    ctx.clearRect(0, 0, overlay.width, overlay.height);
}

// Polygon measurement support
let polygonPoints = [];

function startPolygonMeasurement() {
    const overlay = document.getElementById('overlayCanvas');
    const ctx = overlay.getContext('2d');
    polygonPoints = [];
    ctx.clearRect(0, 0, overlay.width, overlay.height);

    overlay.onclick = function(e) {
        const rect = overlay.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        
        polygonPoints.push({x, y});
        
        // Draw current polygon
        ctx.clearRect(0, 0, overlay.width, overlay.height);
        ctx.strokeStyle = '#e76f51';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(polygonPoints[0].x, polygonPoints[0].y);
        for (let i = 1; i < polygonPoints.length; i++) {
            ctx.lineTo(polygonPoints[i].x, polygonPoints[i].y);
        }
        ctx.stroke();

        // Double click to finish
        if (e.detail === 2 && polygonPoints.length >= 3) {
            finishPolygon();
        }
    };
}

function finishPolygon() {
    const overlay = document.getElementById('overlayCanvas');
    const ctx = overlay.getContext('2d');
    
    if (polygonPoints.length < 3) return;

    // Calculate area using Shoelace formula
    let area = 0;
    for (let i = 0; i < polygonPoints.length; i++) {
        const j = (i + 1) % polygonPoints.length;
        area += polygonPoints[i].x * polygonPoints[j].y;
        area -= polygonPoints[j].x * polygonPoints[i].y;
    }
    area = Math.abs(area / 2);

    let value, unit;
    if (userScale) {
        const realArea = (area / (userScale.pixelDistance ** 2)) * (userScale.realMeters ** 2);
        value = realArea.toFixed(2);
        unit = 'm²';
    } else {
        value = area.toFixed(0);
        unit = 'px² (set scale)';
    }

    const newMeasurement = {
        type: 'Area (Polygon)',
        value: value,
        unit: unit,
        timestamp: Date.now()
    };
    
    measurements.push(newMeasurement);
    
    if (!pageMeasurements[currentPageNum]) pageMeasurements[currentPageNum] = [];
    pageMeasurements[currentPageNum].push(newMeasurement);

    updateMeasurementsList();
    
    // Reset
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    polygonPoints = [];
    currentTool = null;
    overlay.onclick = null;
}

function setScale() {
    const real = parseFloat(document.getElementById('scaleValue').value);
    const pixels = parseFloat(document.getElementById('scalePixels').value);

    if (!real || !pixels) {
        alert('Please enter both real measurement and pixel distance.');
        return;
    }

    userScale = {
        realMeters: real,
        pixelDistance: pixels
    };

    alert(`Scale set: ${real} meters = ${pixels} pixels`);
}

function startMeasurement(type) {
    currentTool = type;
    const overlay = document.getElementById('overlayCanvas');
    overlay.style.cursor = 'crosshair';
    
    // Clear previous listeners
    overlay.onmousedown = null;
    overlay.onmousemove = null;
    overlay.onmouseup = null;
    overlay.onclick = null;

    if (type === 'count') {
        overlay.onclick = function(e) {
            const rect = overlay.getBoundingClientRect();
            measurements.push({
                type: 'Count',
                value: 1,
                unit: 'pcs',
                x: e.clientX - rect.left,
                y: e.clientY - rect.top,
                timestamp: Date.now()
            });
            updateMeasurementsList();
        };
        return;
    }

    if (type === 'polygon') {
        startPolygonMeasurement();
        return;
    }

    // Line and Rectangle
    overlay.onmousedown = startDraw;
    overlay.onmousemove = draw;
    overlay.onmouseup = endDraw;
}

function updateMeasurementsList() {
    const container = document.getElementById('measurementsList');
    container.innerHTML = '';

    if (measurements.length === 0) {
        container.innerHTML = '<em style="color:#888;">No measurements on this page yet.</em>';
        redrawCanvasWithLabels();
        return;
    }

    measurements.forEach((m, index) => {
        const div = document.createElement('div');
        div.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding: 6px 4px; border-bottom: 1px solid #eee; font-size: 0.9rem;';
        div.innerHTML = `
            <div>
                <strong>${m.type}</strong><br>
                <span style="color:#555;">${m.value} ${m.unit}</span>
            </div>
            <button onclick="deleteMeasurement(${index})" style="background:none; border:none; color:#e76f51; cursor:pointer; font-size:1.2rem; line-height:1;">×</button>
        `;
        container.appendChild(div);
    });

    redrawCanvasWithLabels();
}

// Show measurement values directly on the canvas
function redrawCanvasWithLabels() {
    const overlay = document.getElementById('overlayCanvas');
    if (!overlay) return;

    const ctx = overlay.getContext('2d');
    ctx.clearRect(0, 0, overlay.width, overlay.height);

    ctx.strokeStyle = '#e76f51';
    ctx.fillStyle = '#1a5f2a';
    ctx.font = 'bold 12px Inter, Arial, sans-serif';
    ctx.lineWidth = 2;

    measurements.forEach((m, index) => {
        if (m.x && m.y) {
            // Draw marker
            ctx.beginPath();
            ctx.arc(m.x, m.y, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Draw label
            ctx.fillStyle = '#1a5f2a';
            ctx.fillText(`${m.value} ${m.unit}`, m.x + 10, m.y - 8);
        }
    });
}

function deleteMeasurement(index) {
    measurements.splice(index, 1);
    
    // Also remove from page storage
    if (pageMeasurements[currentPageNum]) {
        pageMeasurements[currentPageNum].splice(index, 1);
    }
    
    updateMeasurementsList();
}

function clearAllMeasurements() {
    if (confirm('Clear all measurements on this page?')) {
        measurements = [];
        pageMeasurements[currentPageNum] = [];
        updateMeasurementsList();
        
        const overlay = document.getElementById('overlayCanvas');
        if (overlay) {
            const ctx = overlay.getContext('2d');
            ctx.clearRect(0, 0, overlay.width, overlay.height);
        }
    }
}

// Save current takeoff session
function saveTakeoffSession() {
    if (!pdfDoc) {
        alert('No drawing loaded to save.');
        return;
    }
    
    const session = {
        pageMeasurements: pageMeasurements,
        userScale: userScale,
        timestamp: new Date().toISOString()
    };
    
    localStorage.setItem('buildestimate_takeoff_session', JSON.stringify(session));
    alert('Takeoff session saved successfully!');
}

// Load saved takeoff session
function loadTakeoffSession() {
    const saved = localStorage.getItem('buildestimate_takeoff_session');
    if (!saved) {
        alert('No saved takeoff session found.');
        return;
    }
    
    try {
        const session = JSON.parse(saved);
        pageMeasurements = session.pageMeasurements || {};
        userScale = session.userScale || null;
        
        // Load current page measurements
        measurements = pageMeasurements[currentPageNum] || [];
        updateMeasurementsList();
        
        alert('Takeoff session loaded!');
    } catch (e) {
        alert('Failed to load saved session.');
    }
}

// ==================== PROFESSIONAL QS SUMMARY ====================
function updateQSSummary() {
    const includePrices = currentProject.includePrices;
    if (!includePrices) {
        const section = document.getElementById('qsSummarySection');
        if (section) section.style.display = 'none';
        return;
    }

    const section = document.getElementById('qsSummarySection');
    if (section) section.style.display = 'block';

    // Get values from inputs
    const prelimPercent = parseFloat(document.getElementById('preliminariesPercent')?.value) || 10;
    const contPercent = parseFloat(document.getElementById('contingencyPercent')?.value) || 5;
    const vatPercent = parseFloat(document.getElementById('vatPercent')?.value) || 7.5;
    const profitPercent = parseFloat(document.getElementById('profitPercent')?.value) || 10;

    // Calculate subtotal
    let subtotal = 0;
    Object.keys(currentProject.itemQuantities || {}).forEach(itemId => {
        if (currentProject.selectedItems.has(itemId)) {
            const qty = currentProject.itemQuantities[itemId] || 0;
            const price = currentProject.itemPrices[itemId] || 0;
            subtotal += qty * price;
        }
    });

    const preliminaries = subtotal * (prelimPercent / 100);
    const contingency = subtotal * (contPercent / 100);
    const intermediate = subtotal + preliminaries + contingency;
    const vat = intermediate * (vatPercent / 100);
    const profit = intermediate * (profitPercent / 100);
    const grandTotal = intermediate + vat + profit;

    // Update display
    const setText = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.textContent = `₦${value.toLocaleString()}`;
    };

    setText('qsSubtotal', subtotal);
    setText('qsPreliminaries', preliminaries);
    setText('qsContingency', contingency);
    setText('qsIntermediateTotal', intermediate);
    setText('qsVAT', vat);
    setText('qsProfit', profit);
    setText('qsGrandTotal', grandTotal);

    // Save settings
    qsSummarySettings = {
        preliminariesPercent: prelimPercent,
        contingencyPercent: contPercent,
        vatPercent: vatPercent,
        profitPercent: profitPercent
    };
}

// Toggle collapse for QS Summary
function toggleQSSummary() {
    const content = document.getElementById('qsSummaryContent');
    const icon = document.getElementById('qsToggleIcon');
    
    if (!content || !icon) return;

    if (content.style.display === 'none') {
        content.style.display = 'block';
        icon.textContent = '−';
    } else {
        content.style.display = 'none';
        icon.textContent = '+';
    }
}

// Reset all unit prices
function resetAllPrices() {
    if (!confirm('Reset all unit prices to empty?')) return;

    currentProject.itemPrices = {};
    
    // Clear price inputs in the review table
    const priceInputs = document.querySelectorAll('.price-input');
    priceInputs.forEach(input => {
        input.value = '';
    });

    // Refresh review and summary
    generateReview();
}

function applyMeasurementsToEstimate() {
    if (measurements.length === 0) {
        alert('No measurements to apply.');
        return;
    }

    // Create a nice manual linking interface
    let html = `<div style="max-height: 400px; overflow-y: auto;">`;
    html += `<p style="margin-bottom: 1rem; color: #444;">Assign each measurement to the correct item in your estimate:</p>`;

    measurements.forEach((m, index) => {
        html += `
            <div style="display: flex; align-items: center; gap: 1rem; margin-bottom: 0.75rem; padding: 0.5rem; background: #f8faf8; border-radius: 6px;">
                <div style="flex: 1; min-width: 140px;">
                    <strong>${m.type}</strong><br>
                    <span style="font-size:0.9rem;">${m.value} ${m.unit}</span>
                </div>
                <select id="link-${index}" style="flex: 2; padding: 8px; border-radius: 6px; border: 1px solid #ccc; font-size: 0.95rem;">
                    <option value="">-- Select BOQ Item --</option>
        `;

        // Dynamically add all BOQ items
        Object.keys(ITEM_LABELS).forEach(itemId => {
            let selected = '';
            // Smart pre-selection
            if ((m.type.includes('Length') || m.type.includes('Area')) && itemId.includes('wall')) selected = 'selected';
            if (m.type.includes('Area') && (itemId.includes('floor') || itemId.includes('tile') || itemId.includes('screed'))) selected = 'selected';
            if (m.type === 'Count' && (itemId.includes('window') || itemId.includes('door'))) selected = 'selected';

            html += `<option value="${itemId}" ${selected}>${ITEM_LABELS[itemId]}</option>`;
        });

        html += `</select></div>`;
    });

    html += `</div>`;

    // Show nice modal for linking
    const modal = document.createElement('div');
    modal.style.cssText = 'position:fixed; top:0; left:0; right:0; bottom:0; background:rgba(0,0,0,0.65); display:flex; align-items:center; justify-content:center; z-index:3000;';
    modal.innerHTML = `
        <div style="background:white; padding: 2rem; border-radius: 12px; max-width: 750px; width: 92%; box-shadow: 0 10px 30px rgba(0,0,0,0.2);">
            <h3 style="margin-top:0; color:#1a5f2a; margin-bottom: 1rem;">Link Measurements to Your BOQ</h3>
            ${html}
            <div style="margin-top: 1.5rem; display: flex; gap: 1rem; justify-content: flex-end;">
                <button onclick="this.closest('div[style*=\'position:fixed\']').remove()" class="btn-sm" style="padding: 0.7rem 1.5rem;">Cancel</button>
                <button onclick="confirmApplyMeasurements(this)" class="btn-next" style="padding: 0.7rem 1.8rem;">Apply to Estimate</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
}

function confirmApplyMeasurements(button) {
    const modal = button.closest('div[style*="position:fixed"]');
    if (!modal) return;

    let appliedCount = 0;

    measurements.forEach((m, index) => {
        const select = document.getElementById(`link-${index}`);
        if (!select || !select.value) return;

        const itemId = select.value;
        const val = parseFloat(m.value);
        if (isNaN(val) || val <= 0) return;

        // Apply the measurement value to the selected item
        currentProject.itemQuantities[itemId] = (currentProject.itemQuantities[itemId] || 0) + Math.round(val);
        appliedCount++;
    });

    modal.remove();
    closeTakeoffModal();

    if (appliedCount > 0) {
        alert(`Successfully linked and applied ${appliedCount} measurements to your estimate!`);
        generateReview();
    } else {
        alert('No measurements were linked. Please select items for your measurements.');
    }
}
