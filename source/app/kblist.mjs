// "Which keyboards work?": every Hall effect keyboard we know of, with one
// plain answer each. Pure data and one search; no page, no USB.
//
//   import { findKeyboards } from "./kblist.mjs";
//   findKeyboards("mad 68")  -> [{ brand, model, way, tested, caseOpen, short, verdict }]
//
// way: "known" | "open" | "learn" | "settings" | "never" (as in app/route.mjs)
// tested: "real" (Soul has run on a real one) or "pretend"
// The list itself is made from tools/he_coverage.csv by tools/he_coverage.py.

const NOT_YET = "Not tried on a real one yet.";
// code -> [way, short badge, the one line people read]
export const VERDICTS = {
  "known": ["known", "Case shut", "Soul goes on with the case shut."],
  "known-file": ["known", "Case shut", "Soul goes on with the case shut. You need the maker's firmware file first."],
  "known-copy": ["known", "Case shut", "Soul goes on with the case shut. To get back to stock you need a stock copy first, from the maker or another owner. Or you agree there is no way back."],
  "open": ["open", "Open the case once", "You open the case once to put Soul on. Your stock firmware is saved first."],
  "open-ry": ["open", "Open the case once", "You open the case once to put Soul on. Your stock firmware is saved first. Plug it in and check its model: with a stock copy the case can stay shut."],
  "learn": ["learn", "Can be tried", "Soul has a version for its chip. Run the maker's updater once while Soul HE watches. It then tries to work out the rest."],
  "learn-unknown": ["learn", "Can be tried", "Nobody knows its chip yet. Run the maker's updater once while Soul HE watches. It then says if Soul fits."],
  "settings": ["settings", "Settings only", "Soul can't go on this one. You can still change press depth and Rapid Trigger here."],
  "signed": ["never", "Not possible", "Soul can't go on. The keyboard only takes firmware signed by its maker."],
  "encrypted": ["never", "Not possible", "Soul can't go on. The maker scrambles its updates."],
  "multi": ["never", "Not possible", "Soul can't go on. Several chips share the work inside, and Soul runs on one."],
  "small": ["never", "Not possible", "Soul can't go on. Its chip is too small."],
  "locked": ["never", "Not possible", "Soul can't go on. The chip is locked, so the stock firmware would be lost for good."],
  "nochip": ["never", "Not yet", "There is no Soul for its chip yet."],
  "nothall": ["never", "Not possible", "Soul can't go on. Its keys don't use Hall effect sensors."],
  "razer": ["never", "Not possible", "Soul HE never sends a Razer keyboard anything. A wrong command can break one for good."],
};

// BEGIN LIST (made by tools/he_coverage.py, do not edit)
const CODES = ["learn-unknown","known-copy","learn","known-file","open","open-ry","settings","known","signed","multi","known-copy!","nochip","nothall","known!","razer","locked","small"];
const LIST = [
["8BitDo","Retro 68HE",0],
["ABKO","AM61",0,"NX108",1],
["Acer Predator","Aethon 750 TKL (HE)",0],
["Acrox","KM9",1],
["AIM1","A75 JIS",1,"MATATAKI (JIS)",1,"MATATAKI (US)",1],
["AJAZZ","AK029 V2 (RY6602 version)",2,"AK680 MAX",1,"AK680 MAX (SparkLink version)",0,"AK680 MC",1,"AK680 V2 HE",0,"AK820 MAX HE (0C45:8033)",0,"AK820 MAX HE (Sonix version)",3,"AK820 MAX HE (wired 8K, Witmod)",4,"AK980 MAX HE",3,"ALUX60",1,"ALUX68 AIR",1,"ALUX68 PLUS (RY5088 version)",5,"ALUX68 PRO",1,"NS67",1,"NS67 PRO",1,"NS87",1],
["AKETE","GT60 / GT64",5,"K808 / K810",5],
["Akko","5075 V3 HE",1,"5075 V5 HE",1,"5075 V5 TMR",1,"5075B V2 HE",1,"5075S HE",1,"5087 V3 HE",1,"5087 V5 HE",5,"5087 V5 TMR",1,"5087B V2 HE",1,"5087S V2 HE",1,"5098 V5 HE / TMR",5,"5108 V5 HE",5,"Armor Alice HE",1,"FUN60 / FUN87 KizunaAI",1,"Gem 01 / Gem 02",1,"KF105 TMR / KF106 TMR",5,"LUX75 HE",5,"Mineral 01 / Mineral 02",1,"MOD007 PC HE",5,"MOD007 V5 HE",1,"MOD007B V3 HE",6,"MOD007B V3 HE (RY5088 version)",1,"MOD007S V3 HE",1,"MOD007S V3 HE (UK)",7,"MOD68 HE",1,"RAID 75 HE",5,"RAY68",1,"TAC75 HE",7,"TAC75 HE (Bytech version)",2,"TAC87 HE",1],
["Angry Shark","Final 75",1],
["AntGamer","AGK75 (YiChip version)",6,"AGK75 PRO",1,"AGK75 U2",7,"AGK87",1],
["Arbiter Studio","ARC 65 HE",0,"Polar 65 HE",0,"Polar 75 Pro",0],
["Ardor Gaming","Radiant",1,"Viper (RY5088 version)",1,"Viper (Witmod version)",4],
["Astromeda","AMGK80",1],
["ASUS ROG","Azoth 96 HE",8,"Falcata (split 75%)",8,"Falchion Ace 75 HE",0,"Falchion Ace HFX",0],
["ATK","60 RX",9,"68 RX",9,"ATK68 / ATK68 L / ATK75 (first version)",9,"ATK68 Air",9,"ATK68 V2",2,"ATK68 V2 Pro",3,"EDGE 60 HE",9,"EDGE 60 HE Ultimate",0,"EDGE 63 HE",9,"EDGE 75 HE",9,"Hex 80 V2",0,"Hex80",9,"RS6",9,"RS6 / 68 V3",9,"RS6 Air",9,"RS6 Cube (68 V4)",9,"RS6 V2",9,"RS63 Air",9,"RS7 RGB",2,"RS7 Turbo",9,"RS7 V2 / RS7 Air",9,"RS8 Air HE",0],
["Attack Shark","Beat75",1,"K85",1,"K85 (YiChip version)",6,"K85 Pro HE",1,"K86 HE (RY6602 version)",2,"K86 HE (YiChip versions)",6,"K86 RGB / K75 RGB / K13",6,"M36 HE",6,"M86",2,"R68 HE",1,"R75 Pro HE",1,"R82 HE",1,"R82 Pro HE",1,"R85 HE",1,"R85 Ultra",1,"R86 HE / R86 Pro",1,"R86 Pro HE",1,"R86 Ultra",0,"R96 Pro / Ultra",0,"R98 HE / Pro / GT / Ultra",1,"X60",1,"X63 HE",1,"X65",1,"X65 HE",7,"X65 HE (first version)",6,"X65 Pro",1,"X65 Ultra",1,"X68 HE",10,"X68 HE BR",1,"X68 HE V2",5,"X68 MAX",7,"X68 Pro HE",1,"X68 Ultra",1,"X82 HE",1,"X82 Pro HE",1,"X820 Pro (RY5088 version)",1,"X83 HE",5,"X83 Pro (RY5088 version)",5,"X83 Pro / Air / Ultra (ry66xx)",0,"X85 (RY6602)",2,"X85 Pro / X85 Max",6,"X85 Ultra",1,"X86 (Panchip version)",11,"X86 (YiChip version)",6,"X87 Ultra",1,"X87 Ultra (ry6609 version)",0,"X96 HE",1,"X98 HE",1,"X98 Pro / X820",0],
["Attack Shark x AJAZZ","AK029 V2 (RY5088 version)",1],
["ATWO","GK7 MX",1],
["AULA","AG75",0,"F75 HE",3,"HERO 68 HE",2,"HERO 68 HE PRO",0,"HERO 68 HE ULTRA",0,"HERO 75 HE",2,"HERO 84 HE",2,"HERO 87 HE",2,"HERO 99 / 108 HE",2,"HERO HE Air / XS / MINI",2,"KP-TE153",3,"MINI 60 HE",3,"MINI 60 HE MAX",3,"MINI 60 HE PRO",3,"WIN 60 HE (standard)",3,"WIN 60 HE PRO / MAX",0,"WIN 68 HE (standard)",3,"WIN 68 HE PRO / MAX",0,"WIN68 HE Ultra",2],
["Aurora","Aurora 80",5],
["Blackstorm","Renegade",1],
["BOYI","H60Pro",1],
["Cherry Xtrfy","K5 Pro TMR",5,"MX 8.2 Pro TMR",7],
["Chilkey","ND65 CS HE / SF60 HE / Slice68 HE",0,"Slice75 HE",4],
["CIDOO","C60 HE",0,"C75",4],
["Colorful","QY98 Ultra",1],
["Commandion","Aertactil",1],
["Corsair","K70 MAX",11,"K70 PRO TKL",0,"MAKR PRO 75",0,"Vanguard 96",0,"Vanguard Pro 96",0],
["CritHit","C-LAVA 81 PRO",0],
["CyberLynx","M68HE",0],
["Dareu","A75 HE / EK75 RT / EK75 RT 8K / GT87 TMR / Cool68 Pro",0,"COOL 68",2,"EK60 HE / COOL 60 (TK599)",0],
["Dark Project","ALU87B Gamma",0,"Frame 83 Grim / Fable",3],
["Darkforce","Fib(68)",1],
["Darmoshark","K7 MAX",0,"KT68 MAX",0,"TOP75",0,"TOP75 (JIS)",1],
["Deadly Input","K1",1],
["Delux","RTS1 V2",1],
["Devo","MS75",1],
["DNS","GP87HE",1],
["DrunkDeer","A75",6,"A75 Pro",6,"A75 Ultra / A75 Master",6,"G60",6,"G65",6,"G75",6],
["DSPIXEL","DS KEY / Magic 80",1],
["Durgod","K100 HE",0],
["E-YOOSO","HZ-94",4],
["E7","E7 68 PRO V2",1],
["Eden Jade","Eden Jade keyboard",1],
["Edra","EK368RT",1],
["Endgame Gear","KB65HE / KB65HE 8K",0],
["Epomaker","65 (Epomaker 65)",1,"G84 HE",1,"G84 HE PRO",1,"H60",1,"HE108",1,"HE30 / HE30 Pro",0,"HE60",1,"HE60 Lite",6,"HE65 Mag",1,"HE65 V2 / HE65 V2 TMR",1,"HE68 Lite",1,"HE68 Mag",1,"HE75 Mag",1,"HE75 V2",1,"HE75 V2 TMR",1,"HE80",3,"M65",1,"Magcore 87",0],
["Everglide","AE64 Pro",3,"AE68 Max / SU75 (other 30xx boards)",0,"SU66 Max",0,"SU75 Pro (V1 board)",3,"SU75 Ultra / SU75 Pro V2 board",9],
["EvoFox","Ronin HS65",1],
["EWEADN","DEEP68",1,"DEEP68 Pro",0,"DEEP80",1,"DEEP80 Max",0,"DK63 HE",0,"DK68 HE",0,"DK75 HE",0,"DK80 HE",0,"ES68 / ES68 EVO / Lite",0,"Gamma75 HE",0,"K68",1,"SEEK75",1,"SMART 875",1,"X87HE",0,"ZAP68",1,"ZAP68 SE",6,"ZAP68 Ultra",1,"ZAP87",1],
["Fantech","ATOM HE68 / HE68 Pro",3],
["Fighting68","HE",0],
["Fire Phoenix","BK-X68",0],
["FL Esports","Alpha75 / GEO75HE / APEX75 PRO",5,"Blend HE",1,"D75 HE / D98 HE / Flame65S",5,"GP75HE",1,"GP75HE UK",6,"GP87HE / FL750",6,"K239",1,"K268",1,"MK870 HE",1,"NX108",1,"NX68 Pro",1,"Orion75",1,"Q75HE / T80HE / APEX75 / CMK75",5,"X80HE",1],
["Freewolf","F68",1,"F68 PRO",1],
["Fuego","GKB904",1],
["Funbey (纷贝)","AST V68 / Coke V68",1],
["Fury","Kanabo K6",5],
["FuryCube","M30HE (keypad)",2,"M35HE",2,"M68HE v2",2],
["G-Tune (Mouse Computer)","GMK-82",7],
["GamaKay","LK75",1,"NS68",1,"NS75",1,"TK75 HE",1,"TK75 HE V2",1,"TK75 TMR",1,"TK75HE (first 2024 units)",6,"TK84-V1",1],
["GameBooster","Rapid HE",1],
["GamePower","Lunor HE75",5,"Nera HE65",1,"Nexa HE60",6,"TIRUS HE80",1],
["Gamepro","MK160B MAX",1],
["Genesis","Magni 330",1,"Magni XV",1],
["GKX","GKX68",1],
["Glorious","GMMK 3 HE (65 / 75 / 100)",11,"GMMK 3 Pro HE (65 / 75 / 100)",11],
["GravaStar","K98 Pro",2,"Mercury V75 / V75 Pro",0,"Mercury V75 Lite",0],
["GT60","GT60",1],
["GVSTONE","GV10M-8K",12,"GV8M-8K",12],
["Hammerwolf","Hammerwolf keyboard",5],
["Hator","GEO65HE",5,"HTK4800 / HTK4880",5,"K2405",5,"K2506",5,"Skyfall 65 MAG Ultima 8K",7,"Skyfall 65 MAG Ultra 8K",7,"Skyfall 80 MAG Ultima 8K",7,"Skyfall 80 MAG Ultra 8K",5,"T87",1],
["Havit","KB900L / KB904L",1],
["Hawk Gaming","HK560",5,"HK610S",1],
["Higround","Basecamp 65HE",0,"Default 65HE",0],
["Hudie (蝴蝶)","B75",1,"B87",1,"B98",1],
["HyperX","Origins 2 Pro 65 (magnetic)",0],
["IDEEZ","Swift X85",1],
["IDJ","H60HE",1],
["ikbc","CZ-206",0,"MK25069",1],
["IO","Type 68 / 84 Magnetic",3,"Type 68 / 84 Magnetic Pro",0],
["IPI","AURORA65+ / AURORA 75 PRO+ / QBZ65+ / flash68+",2,"Flash75 (Deep Ocean / Thunder V2)",2,"Flash75 Pro (Gemini tri-chip)",9,"QBZ65 / AURORA65 / RAIN65",2,"QBZ75 / Aurora 75 / G75",2],
["IQUNIX","EC75",0,"EV63",0,"EZ60",0,"EZ63",0,"EZ75",0,"EZ80",0],
["IROK","Mars68 Pro",1,"MG75 Pro",0,"MG75 V2",0,"MU68 / NA87 (Witmod)",4,"NA87 Pro / ND63 / MU68 Pro / Mercury68 / Mars68 / Mars75",0,"ND63 (RY5088 version)",1,"ND75 HE",4],
["Jedel","KL166",6],
["Jingsu","KA67",1,"KB98 / KE87 / KD82 / KCC04A",1],
["Kaiku (凯酷)","KC68",1],
["Keyceo","MK221",6,"RT68 / yumi68 / YZ75 Pro-CZ",1],
["Keychron","Carbon 60 HE 8K",0,"F4 HE 8K keypad",0,"J2 HE 8K",0,"J8 HE 8K",0,"K10 HE",7,"K2 HE",7,"K2 HE / K4 HE / K10 HE / Q1 / Q3 / Q5 / Q6 HE (newer revisions)",0,"K2 HE Special Editions (Wood / Resin / Concrete)",0,"K3 HE (slim)",0,"K4 HE",7,"K6 HE",7,"K8 HE",7,"Q0 HE",7,"Q1 HE",7,"Q1 HE 8K",2,"Q11 HE (split)",0,"Q12 HE",7,"Q16 HE 8K",0,"Q19 HE 8K",0,"Q2 HE",7,"Q2 HE 8K",2,"Q3 HE",7,"Q3 HE 8K",2,"Q4 HE",7,"Q5 HE",7,"Q5 HE 8K",2,"Q6 HE",7,"Q6 HE 8K",2,"V6 Ultra 8K (magnetic + mechanical)",0],
["Keydous","NJ68 Pro-CP",1,"NJ80-CP V3",1,"NJ81-CP",7,"NJ81-MAX CP",5,"NJ98-CP",1,"NJ98-CP V4 / V4S",1],
["Keyz","Elite 300 HE",1,"Elite 400 HE",5],
["KiiBoom","68C",1,"Cybrix29",1,"Cybrix30",5],
["Koda","A68",1],
["Krux","Morr",5],
["Kysona","KM82 HE",1,"KM82 HE Master",5],
["Lamzu","Atlantis Pro (HE keyboard)",0],
["Langtu","BOOM68",3],
["Lemokey","L0 HE (one-handed)",0,"L1 HE",7,"L5 HE 8K",0,"P1 HE",7,"P2 HE",7,"P3 HE",7],
["Lenovo","Legion K98",1],
["LinkerFoo","LF67R1",1],
["Lofree","Hyzen",0],
["Logitech G","G515 RAPID TKL",8,"PRO X TKL RAPID",8,"PRO X2 RAPID",8],
["Lomz","Lomz 75S",1,"MVP",5],
["Luminkey","Luminkey65 HE Ultra / Luminkey75 V2 HE / Titan75 HE",0,"Magger60 HE",7,"Magger68 HE (Plus / Pro / Ultra)",0],
["M4G","MAG 68 HE",1],
["Machenike","K500-M61",0,"K500-M81",0],
["MadLions","FIRE68 (Artery version)",7,"FIRE68 (WCH version)",2,"FIRE68 Pro (Artery version)",7,"FIRE68 Pro (WCH version)",2,"FIRE68 Pro V2",2,"FIRE68 Ultra (Artery version)",7,"FIRE68 Ultra / Ultra V2 (WCH version)",2,"FIRE68 Ultra Limited (Artery version)",7,"FIRE68 Ultra Limited (WCH version)",2,"FIRE68 V2",2,"MAD 68 Pro R",2,"MAD Light 60 HE",13,"MAD Light 68 HE",7,"MAD Smart",0,"MAD60 HE",7,"MAD60 HE Limited",7,"MAD60 HE RGB",7,"MAD60 HE RGB (ISO)",7,"MAD60 HE RGB V2",7,"MAD60 HE Ultra",7,"MAD60 HE V2 (RGB, Ultra)",7,"MAD60 Light (Artery version)",7,"MAD60 Light (older updater)",0,"MAD60 Pro",7,"MAD63 HE",7,"MAD68 HE",7,"MAD68 HE Limited",13,"MAD68 HE RGB",7,"MAD68 HE Ultra",7,"MAD68 HE V2 (RGB, Ultra)",7,"MAD68 Light (Artery version)",7,"MAD68 Light (older updater)",0,"MAD68 Pro",7,"MAD68 R (Artery version)",7,"MAD68 R (WCH version)",2,"MAD68 V2 Dual",0,"MAG68",7,"NANO68 (Artery version)",7,"NANO68 (WCH version)",2,"NANO68 Plus",2,"NANO68 Pro (Artery version)",7,"NANO68 Pro (WCH version)",2,"NANO68 Ultra",2,"Titan68 Turbo",0,"Z60 Ultra",7,"Z68 Ultra",7],
["MageGee","AIR68",1,"CAPTAIN87",1,"MK-BOX (YiChip)",6,"MK25020",1,"MK25022",1],
["Mambasnake","M82HE",1,"X60HE",1],
["MCHOSE","Ace 60",2,"Ace 60 Pro",2,"Ace 60 Pro ISO / Ace 75 16K / GOD 60 / Jet 75 III",0,"Ace 60 Pro Nordic",2,"Ace 60X",2,"Ace 68",2,"Ace 68 Air 2",0,"Ace 68 Air II",2,"Ace 68 Air III",0,"Ace 68 GT / Ace 68 Turbo 16K",11,"Ace 68 III",0,"Ace 68 Pro",2,"Ace 68 Turbo 8K",0,"Ace 68 V2 III",0,"Ace 75 8K",0,"GT75",11,"Jet 75",2,"Mix 87 (first version)",2,"Mix 87 III",0,"Zero75X",2],
["MechLands","M75",1],
["Meetion","Magic A68 / A75",1],
["Meletrix","BOOG75 / Zoom75 HE",9,"Zoom65 V3 HE",9],
["MelGeek","MADE68 Air",4,"MADE68 Pro",4,"Real67",4],
["Micropack","GK-68M",1,"GK-A68MW",5,"K-68M",1],
["Mixingren (咪星人)","C84 / K84-CZ",1,"H60",1,"H60 Pro / H64 Pro / Mi60 / MI68",1],
["Monka","MG75S HE / M1W HE",6],
["MonsGeek","FUN60",7,"FUN60 MAX",7,"FUN60 Pro",7,"FUN60 Ultra",7,"FUN68",1,"FUN68 ISO",5,"FUN75",1,"FUN87 HE",5,"M1 V5 HE",1,"M1 V5 TMR",1,"M2 V5 HE",1,"M3 V5 HE",1,"Shine68",5,"Verve68",7,"Verve68T",1],
["Monstargear","GUTS",0],
["MSI","STRIKE 700 HE / STRIKE 700 Wireless 8K HE",5],
["NDIY","N98",1,"YM75 HE",5],
["Neo","Neo65 Sonic HE+",0],
["Ninjadog","Varna Atlas",1],
["NOPPOO","HE board (YiChip)",6],
["NOS","C800",1,"Tigo Muninn",1],
["NuPhy","Air60 HE",2,"Air75 HE",7,"BH65 / WH80 / WINMIX (magnetic)",0,"Field75 HE (V1 / V2)",2,"Halo65 HE",2],
["Nyfter","Nyf HE 61K",1,"Nyf HE 82K",7],
["NZXT","Function Elite MiniTKL",0],
["Oniverse","Maegnus",1],
["Ousaid","CN61T",1,"DK82HE / DK968",1,"HE61 / HE68 Pro",1,"HE75",5,"HE986 / HE968",1,"HG68 HE",1],
["PIIFOX","DEFENDER 68",1,"Defender 75",1,"ER75 / Walker 75 (YiChip)",6,"ER75 Pro",1,"Swift68 HE Lite",1],
["PSYCommu","P1",1],
["Pulsar","PCMK 2 HE TKL",0],
["Pwnage","Zenblade 65 / Zenblade 65 V2",0],
["Qwertykeys","Neo75 (HE) / Neo98 HE",5],
["Rakk","Hanan",1],
["Rakka","Edge80",0],
["Rampage","Fushi / Fushi 75",1,"Kaisel",1,"ZENITH PRO",1],
["Razer","Huntsman V3 HE Magnetic 8KHz Mini 65%",14,"Huntsman V3 HE Magnetic 8KHz TKL",14,"Huntsman V3 Pro / TKL / Mini (analog optical)",12],
["Red Square","Alumix 104 Yotei",3,"Alumix 68 Yotei",3],
["Redragon","EISA K686 HE",3,"K552-M / Kumara RT Magnetic",3,"K556RGB-M",3,"K617 HE",3,"K673 HE",3,"K729 OTIIM",0],
["RongYuan (white label)","CNC60 / G1011 / Z68A",1,"CX68-2",1,"DK82 HE",1,"FF101",12,"FK51D2",1,"FK51H0-B",1,"GK06-61",1,"GK8140G",5,"GM870Pro",1,"IK75 / IRIS 75 / GK75",1,"K1 (68 keys)",5,"K114R",5,"K67",1,"KF068",1,"MAG-68 HE",1,"MK-23",1,"MK129",1,"mono60 HE / mono68 HE",1,"Phantom X68PG",1,"Phantom X68RB",1,"RXD 60 Pro HE",5,"SG8905",1,"SG8992",1,"TK35",1,"Vanta X1 / Vanta X3",5,"X107",1,"X68 Pro",1],
["Royal Axe","VK63",1,"X68",7],
["Royal Kludge","A72 HE 8K",1,"AS68",0,"C61 HE",0,"C68 HE",0,"C84 HE",0,"C87 HE",0,"C96 HE",0,"C98 HE (8 kHz)",0,"M75 HE",0,"RK-C60 / R75 Pro (magnetic) / RK_858",2,"RK68 HE",2],
["Salpido","SHOT209",6],
["SARU","KX69HE / KX78HE",1],
["Savio","Astral",1],
["Shortcut Studio","Bridge75 HE",0],
["Sikakeyb","Castle HM80 HE",0,"FNP75 HE",0],
["Skyloong","GK61",1,"GK68",1,"GK75",7],
["Sony","INZONE KBD-H75",0],
["SPAWN","HE keyboard (0C45:8A01)",0],
["Spyself","H60",1],
["SteelSeries","Apex Pro (2024)",9,"Apex Pro Gen 3 (full size)",9,"Apex Pro Gen 3 TKL",11,"Apex Pro Gen 3 TKL Cyber / Steel",11,"Apex Pro Mini / Mini (2024)",15,"Apex Pro Mini Gen 3",15,"Apex Pro TKL (2023)",11,"Apex Pro TKL Gen 3 White",11,"Apex Pro TKL Wireless (2023 / Gen 3)",9],
["strayfe","75% HE Pro",1,"x PietSmiet 100 HE",5],
["Sunrose","JK82-1",1],
["Sunsonny","N-J100",1],
["Super68","SUPER68",1,"SUPER75",1],
["Syntech","Chronos 68",1],
["Thunderobot","VIC68",0],
["Titan Nation","Storm68",7,"TITAN60",7,"TITAN68HE",7],
["Turtle Beach","Vulcan II TKL Pro",0],
["UluGames","Howl 75 / Howl 75 V2",1],
["URX","Core 68HE / 75HE",1,"Core 68HE Pro",5],
["Varmilo","Minilo75 HE",0,"Muse65 HE",0,"Muse75 HE",0],
["VARO","VM65 / VM75 / VM87 HE",0],
["Veekos","Shine60",1],
["Velox","6701",1],
["VGN","Lightning 68 / Neon75 Turbo",9,"Neon HE / 8670 / GK8640GW PRO",5,"Neon68 Turbo / Neon75 Air",5,"Neon75",1],
["VKMS","Cyber 68 / Pro",5,"MAG75 Max",7,"NB68",5,"NB68 Max",5,"VK MAG68",5,"VK MAG68 Max",5,"VK MAG75",7,"VK MAG75 Lite",7,"VK MAG75 Pro",7,"VK99",1,"VK99 Gaming",5],
["Waizowl","Lightning 60 HE",0],
["Weikav","EG75 HE",0],
["Winstar","RK-X44-67",1,"RK-X44-68",1],
["WLMOUSE","Ying75",4],
["Wobkey","Rainy 75 HE / RT",0],
["Womier","K75 TMR",5,"KF305",1,"M68 HE / M68 HE V2",0,"M68 HE Pro",5,"SK61 HE",1,"SK75 TMR",1,"WD75-HE",1],
["Wooting","60HE (ARM)",0,"60HE (AVR, 2022)",16,"60HE v2",8,"60HE+",7,"80HE",7,"80HE+",8,"Two HE (ARM)",0,"Two HE (AVR)",16,"Two Lekker",16,"UwU",0,"UwU RGB",0],
["XC-1","XC-1",1],
["Xeron","MAX K68",1],
["XinMeng","Beat65",1,"Beat68",1,"Beat75",1,"K68 / Zero75",1,"K980",1,"K982D",1,"X87 / X98 V3 / Zero 68",1],
["Yunzii","B75 Pro",1,"RT68",6,"RT75",6,"RT75 Pro",1,"RT80",6],
["ZENAIM","ZENAIM Keyboard",0],
];
// END LIST

const squeeze = (t) => String(t || "").normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
let all = null;
export function allKeyboards() {
  if (all) return all;
  all = [];
  for (const [brand, ...rest] of LIST) for (let i = 0; i < rest.length; i += 2) {
    const real = CODES[rest[i + 1]].endsWith("!"), code = CODES[rest[i + 1]].replace("!", "");
    const [way, short, line] = VERDICTS[code];
    // The one real run that needed the case open says so
    const opened = real && code === "known-copy";
    all.push({ brand, model: rest[i], way, code, tested: real ? "real" : "pretend", caseOpen: way === "open", short,
      verdict: way === "never" ? line : `${line} ${opened ? "Soul runs on a real one, put on with the case open. The case shut way is not tried yet." : real ? "It runs on a real one." : NOT_YET}` });
  }
  return all;
}

// Every word of `text` must be in the brand or model ("mad68", "MAD 68 HE" and
// "madlions 68" all find it). Best match first. Nothing typed: nothing found.
export function findKeyboards(text, limit = 40) {
  const words = String(text || "").split(/[\s/,]+/).map(squeeze).filter(Boolean);
  if (!words.length) return [];
  const whole = words.join("");
  const hits = [];
  for (const k of allKeyboards()) {
    const b = squeeze(k.brand), m = squeeze(k.model), bm = b + m;
    if (!words.every((w) => bm.includes(w)) && !bm.includes(whole)) continue;
    const parts = k.model.split(/\s*[/,(]\s*/).map(squeeze);
    const score = parts.includes(whole) || bm === whole || parts.some((p) => b + p === whole) ? 0
      : parts.some((p) => p.startsWith(whole) || (b + p).startsWith(whole)) ? 1 : m.includes(whole) ? 2 : 3;
    hits.push([score, k]);
  }
  return hits.sort((a, b) => a[0] - b[0]).slice(0, limit).map((h) => h[1]);
}

// How many of each, for a line above the search box
export function countKeyboards() {
  const n = { all: 0, brands: LIST.length, known: 0, open: 0, learn: 0, settings: 0, never: 0, real: 0 };
  for (const k of allKeyboards()) { n.all++; n[k.way]++; if (k.tested === "real") n.real++; }
  return n;
}
