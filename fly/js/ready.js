// The aircraft to choose from: what the menu says about each. key: the name in the link (#aircraft=...), "navion" for the Navion, which has no file.
// The figures are published ones; where each comes from stands in tools/ready.js, tools/c101.js and js/physics.js.
export const HANGAR = [
  { key: "c172p", name: "Cessna 172P", short: "Cessna", role: "Four-seat trainer", facts: ["123 kt", "11.0 m", "1.1 t"], text: "A four-seat trainer with 160 hp. It is stable and comes over the fence at about 60 knots." },
  { key: "c101", name: "C-101 Aviojet", short: "C\u2011101 jet", role: "Jet trainer", facts: ["370 kt", "10.6 m", "4.5 t"], text: "A two-seat Spanish trainer with one turbofan and 370 knots at sea level." },
  { key: "f16", name: "F-16C", short: "F\u201116", role: "Fighter", facts: ["795 kt", "9.1 m", "12.3 t"], text: "One engine with an afterburner that lights above 61 % power, up to 9 g, and a head-up display that lies on the real horizon." },
  { key: "a320", name: "Airbus A320", short: "A320", role: "Airliner", facts: ["487 kt", "33.9 m", "64.5 t"], text: "A twin-engine airliner at 64.5 tonnes. It answers slowly, so plan the approach early. The cockpit displays work." },
  { key: "p51d", name: "P-51D Mustang", short: "Mustang", role: "Fighter of 1944", facts: ["382 kt", "11.3 m", "4.2 t"], text: "An escort fighter with 1,490 hp on take-off and 440 mph at 25,000 ft. It has a tail wheel, so keep it straight with the rudder." },
  { key: "spitfire", name: "Spitfire Mk IIa", short: "Spitfire", role: "Fighter of 1940", facts: ["308 kt", "11.2 m", "2.8 t"], text: "A 1940 fighter with a Merlin engine and 354 mph at 17,550 ft. The long nose hides the runway until the tail comes up." },
  { key: "cub", name: "Piper J-3 Cub", short: "Cub", role: "Light two-seater", facts: ["76 kt", "10.7 m", "0.55 t"], text: "65 hp, a tail wheel and no flaps. You fly it from the back seat." },
  { key: "ask21", name: "ASK 21", short: "ASK\u00a021 glider", role: "Two-seat glider", facts: ["135 kt", "17.0 m", "0.6 t"], text: "A glider without an engine. It starts 600 m above the runway, sinks 0.7 m a second and has one try at the landing." },
  { key: "dr400", name: "Robin DR400", short: "DR400", role: "Four-seat tourer", facts: ["150 kt", "8.7 m", "1.1 t"], text: "A French four-seater with 180 hp and a wooden wing whose outer panels are bent upwards." },
  { key: "dhc6", name: "Twin Otter", short: "Twin Otter", role: "Bush airliner", facts: ["187 kt", "19.8 m", "5.7 t"], text: "Two turboprops, a fixed landing gear and large flaps for short runways." },
  { key: "navion", name: "Navion", short: "Navion", role: "Four-seat tourer", facts: ["130 kt", "10.2 m", "1.2 t"], text: "It flies on published stability data for the real aircraft and is drawn with simple shapes." },
];
