# Mostrare in mappa i risultati di un modello idraulico 2D

Proposta, non ancora sviluppata. Dicembre 2026.

Il PoC sugli allagamenti ragiona per livelli: non sa quanta acqua arriva né quando. Un modello 2D (HEC-RAS, LISFLOOD-FP) lo calcola e produce un raster di profondità per ogni istante. Proponiamo di mostrare quei raster come **acqua stesa sul terreno e animata con la timeline**, in due passi. I voxel non servono.

## Passo 1: prova senza codice

Si pubblicano i GeoTIFF di profondità su GeoServer come ImageMosaic con dimensione tempo e si aggiungono al catalogo come `wms`: TerriaJS gestisce già la timeline. Basta per capire se il dato è utile. Limite: a ogni istante si scarica un'immagine nuova e l'animazione procede a scatti.

## Passo 2: un layer dedicato

1. Uno script converte ogni raster in un PNG (profondità in cm su 16 bit) e scrive un JSON con estensione e istanti.
2. Un nuovo catalog item usa `DiscretelyTimeVaryingMixin` per la timeline e il disegno dell'acqua del PoC (`createFloodPrimitive`), con due texture: l'istante prima e quello dopo, sfumate fra loro.
3. Si caricano solo gli istanti vicini a quello mostrato. Sulla griglia del Secchia (1826 × 1705 celle) ognuno pesa 6 MB non compressi.

L'indice delle celle raggiungibili non serve più: la connettività è già nel risultato del modello.

## Perché non i voxel

L'articolo di Cesium su [Orion Wx](https://cesium.com/blog/2026/12/07/orion-wx-weather-with-3d-tiles-voxels/) mostra un temporale, che cambia davvero con la quota. Un modello 2D dà invece un solo valore di profondità per cella.

|                            | Acqua stesa sul terreno      | Voxel                                               |
| -------------------------- | ---------------------------- | --------------------------------------------------- |
| Dati per istante (Secchia) | 6 MB                         | circa 500 MB, con strati da 25 cm fino a 10 m       |
| Animazione nel tempo       | timeline già in TerriaJS     | CesiumJS 26.3 la rifiuta per i voxel in 3D Tiles    |
| Aderenza agli argini       | segue il terreno a ogni zoom | scatole che non coincidono col terreno visualizzato |

I voxel tornano utili con un modello 3D: cuneo salino nel Po, temperatura, inquinanti. Per quelli c'è già il branch `rer3d_to_8.13-voxels`.

## Da dove prendere i dati

- **HEC-RAS 2D**: RAS Mapper esporta le profondità istante per istante come raster (Stored Maps).
- **LISFLOOD-FP**: griglie ASCII di profondità a intervalli fissi.
- **PGRA**: la Regione [distribuisce poligoni](https://ambiente.regione.emilia-romagna.it/it/suolo-bacino/sezioni/piano-di-gestione-del-rischio-alluvioni/guida_utilizzodati_download_mappep_2022_all1.pdf) delle aree allagabili. Non abbiamo trovato raster di profondità: così com'è può fare da confronto, non da sorgente.

Per partire serve **una simulazione di esempio**, meglio se sul Secchia, con il sistema di riferimento e gli istanti dichiarati.
