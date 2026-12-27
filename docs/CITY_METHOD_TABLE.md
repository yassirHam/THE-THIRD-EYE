# Where does a simple correction help?

Mean absolute error of the fire-detection rate against Aqua, over the open eligible months of 2022–2025. Lower is better. The lowest value of each row is in bold.

The simple factor had a lower error than no correction in 15 of 42 boxes. Lowest error by box: no correction in 22, simple factor in 10, seasonal factor in 9, Residual AI in 5. Tied boxes count once for each tied method.

This table was made after the open results were known. It describes these boxes and cannot be used to choose a method for one of them. Boxes can overlap, share weather and have few fires, so the rows are not independent tests. A factor from one box must not be used in another place.

The same comparison is on the map in the [Research Lab](https://the-third-eye-redemption.vercel.app/lab?mode=expert): choose “All 62 cities”, then “Where does a simple correction help?”.

Refresh with `python benchmark/city_method_table.py --write`.

| City box | Months | No correction | Simple factor | Seasonal factor | Residual AI |
|---|---:|---:|---:|---:|---:|
| Casablanca, Morocco | 36 | 0.0101 | **0.0098** | 0.0103 | 0.0114 |
| Fes, Morocco | 36 | 0.0043 | 0.0033 | **0.0033** | 0.0040 |
| Kenitra / Maamora Forest, Morocco | 36 | **0.0112** | 0.0214 | 0.0195 | 0.0200 |
| Larache / Ksar El Kebir, Morocco | 36 | **0.0169** | 0.0195 | 0.0200 | 0.0176 |
| Meknes / Ifrane Middle Atlas, Morocco | 36 | 0.0041 | **0.0034** | 0.0044 | 0.0037 |
| Tangier, Morocco | 36 | **0.0432** | 0.0435 | 0.0471 | 0.0439 |
| Tetouan / Chefchaouen Rif, Morocco | 36 | 0.0331 | 0.0299 | 0.0291 | **0.0277** |
| Atlanta, GA, USA | 37 | 0.0097 | **0.0084** | 0.0088 | 0.0090 |
| Austin, TX, USA | 38 | **0.0162** | 0.0210 | 0.0214 | 0.0213 |
| Boise, ID, USA | 37 | **0.0130** | 0.0283 | 0.0283 | 0.0528 |
| Boulder / Front Range, CO, USA | 37 | 0.0142 | 0.0175 | **0.0136** | 0.0172 |
| Charlotte, NC, USA | 37 | **0.0196** | 0.0314 | 0.0502 | 0.0359 |
| Chicago, IL, USA | 37 | 0.0281 | **0.0266** | 0.0277 | 0.0335 |
| Dallas-Fort Worth, TX, USA | 38 | 0.0078 | **0.0076** | 0.0081 | 0.0077 |
| Denver, CO, USA | 38 | **0.0080** | 0.0152 | 0.0153 | 0.0145 |
| Detroit, MI, USA | 37 | **0.0367** | 0.0420 | 0.0434 | 0.0589 |
| El Paso, TX, USA | 38 | **0.0098** | 0.0099 | 0.0098 | 0.0100 |
| Fresno / Sierra Foothills, CA, USA | 38 | **0.0233** | 0.0269 | 0.0280 | 0.0257 |
| Houston, TX, USA | 37 | **0.0168** | 0.0212 | 0.0227 | 0.0189 |
| Las Vegas, NV, USA | 38 | **0.0000** | **0.0000** | **0.0000** | 0.0010 |
| Los Angeles, CA, USA | 38 | 0.0293 | 0.0180 | 0.0182 | **0.0168** |
| Maui / Lahaina, HI, USA | 39 | **0.0347** | 0.0445 | 0.0443 | 0.0626 |
| Medford / Southern Oregon, OR, USA | 39 | **0.0327** | 0.0380 | 0.0472 | 0.0388 |
| Miami, FL, USA | 38 | 0.0155 | 0.0128 | **0.0111** | 0.0154 |
| Minneapolis-St. Paul, MN, USA | 37 | 0.0119 | **0.0117** | 0.0129 | 0.0123 |
| Nashville, TN, USA | 37 | 0.0243 | 0.0308 | 0.0338 | **0.0238** |
| New Orleans, LA, USA | 37 | 0.0099 | **0.0097** | **0.0097** | 0.0134 |
| New York City, NY, USA | 38 | 0.0074 | 0.0066 | **0.0062** | 0.0071 |
| Orlando, FL, USA | 38 | 0.0395 | 0.0417 | 0.0417 | **0.0370** |
| Paradise / Butte County, CA, USA | 38 | **0.0698** | 0.0722 | 0.0732 | 0.0758 |
| Phoenix, AZ, USA | 38 | 0.0109 | 0.0140 | **0.0101** | 0.0124 |
| Portland, OR, USA | 37 | **0.0066** | 0.0074 | 0.0084 | 0.0098 |
| Redding / Shasta, CA, USA | 39 | **0.0281** | 0.0337 | 0.0374 | 0.0328 |
| Sacramento, CA, USA | 38 | **0.0124** | 0.0138 | 0.0231 | 0.0151 |
| Salt Lake City, UT, USA | 37 | **0.0145** | 0.0171 | 0.0236 | 0.0184 |
| San Antonio, TX, USA | 37 | 0.0166 | 0.0172 | **0.0118** | 0.0179 |
| San Diego, CA, USA | 38 | **0.0213** | 0.0425 | 0.0425 | 0.0348 |
| San Francisco Bay Area, CA, USA | 38 | **0.0069** | 0.0084 | 0.0078 | 0.0072 |
| Santa Fe, NM, USA | 38 | 0.0071 | **0.0066** | **0.0066** | 0.0123 |
| Seattle, WA, USA | 37 | 0.0182 | **0.0142** | 0.0212 | 0.0217 |
| Tampa, FL, USA | 38 | 0.0180 | 0.0167 | 0.0178 | **0.0165** |
| Tucson, AZ, USA | 38 | **0.0077** | 0.0080 | 0.0088 | 0.0082 |
