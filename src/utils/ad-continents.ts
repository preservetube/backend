// Country/territory groups: https://download.geonames.org/export/dump/countryInfo.txt
const adContinents: Record<string, string> = Object.fromEntries(Object.entries({
  AF: 'AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW',
  AS: 'AE AF AM AZ BD BH BN BT CC CN GE HK ID IL IN IO IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN YE',
  SA: 'AR BO BR CL CO EC FK GF GY PE PY SR UY VE'
}).flatMap(([continent, countries]) => countries.split(' ').map(country => [country, continent])))

export default adContinents
