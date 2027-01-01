/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { mdiBasketOutline, mdiBottleWineOutline, mdiBreadSliceOutline, mdiCarrot, mdiCheese, mdiFoodDrumstickOutline, mdiPasta, mdiSnowflake, mdiSprayBottle } from '@mdi/js'
import { findWord, toWordList } from './words.ts'

/** Starter categories of lib/Service/SyncService.php */
const CATEGORY_ICONS: Record<string, string> = {
	produce: mdiCarrot,
	bread: mdiBreadSliceOutline,
	meat: mdiFoodDrumstickOutline,
	dairy: mdiCheese,
	pantry: mdiPasta,
	frozen: mdiSnowflake,
	drinks: mdiBottleWineOutline,
	household: mdiSprayBottle,
}

// Material Design Icons have no potato, tomato or cucumber, emoji do
const EMOJI = toWordList({
	'🍎': 'apfel,äpfel,apple',
	'🍐': 'birne,pear',
	'🍌': 'banane,banana',
	'🍊': 'orange,mandarine,clementine,tangerine',
	'🍋': 'zitrone,limette,lemon,lime',
	'🍇': 'traube,weintraube,grape',
	'🍓': 'erdbeere,strawberry,strawberries',
	'🫐': 'heidelbeere,blaubeere,himbeere,brombeere,blueberry,blueberries,raspberry,raspberries',
	'🍒': 'kirsche,cherry,cherries',
	'🍑': 'pfirsich,nektarine,aprikose,peach,nectarine,apricot',
	'🍍': 'ananas,pineapple',
	'🥭': 'mango',
	'🥝': 'kiwi',
	'🥑': 'avocado',
	'🍉': 'melone,wassermelone,melon',
	'🥥': 'kokosnuss,kokosmilch,coconut,coconut milk',
	'🍅': 'tomate,tomato,tomatenmark,passata,tomato paste',
	'🥒': 'gurke,zucchini,cucumber,courgette,zucchini,gewürzgurke',
	'🫑': 'paprika,pepper',
	'🍆': 'aubergine,eggplant',
	'🎃': 'kürbis,pumpkin',
	'🥔': 'kartoffel,potato,süßkartoffel',
	'🥕': 'möhre,karotte,carrot',
	'🧅': 'zwiebel,schalotte,onion',
	'🧄': 'knoblauch,garlic',
	'🫚': 'ingwer,ginger',
	'🥦': 'brokkoli,blumenkohl,broccoli,cauliflower',
	'🥬': 'kohl,kohlrabi,lauch,porree,spinat,mangold,salat,rucola,sellerie,leek,spinach,lettuce,salad,cabbage,celery',
	'🍄': 'pilz,champignon,mushroom',
	'🌽': 'mais,sweetcorn',
	'🫘': 'bohne,kidneybohne,linse,kichererbse,bean,lentil,chickpea',
	'🫛': 'erbse,zuckerschote,pea',
	'🌿': 'petersilie,basilikum,schnittlauch,dill,koriander,minze,rosmarin,thymian,kräuter,parsley,basil,cilantro,mint,herbs',
	'🍞': 'brot,toast,bread',
	'🥖': 'baguette,brötchen,semmel,roll,bun',
	'🥐': 'croissant',
	'🥨': 'brezel,pretzel',
	'🥯': 'bagel',
	'🍰': 'kuchen,cake',
	'🌯': 'tortilla,wrap,fladenbrot',
	'🥩': 'fleisch,hack,hackfleisch,gehacktes,rind,schwein,schnitzel,steak,gulasch,meat,minced meat,mince,beef,pork',
	'🍗': 'hähnchen,huhn,pute,hähnchenbrust,putenbrust,keule,chicken,turkey',
	'🥓': 'speck,schinken,salami,aufschnitt,bacon,ham',
	'🌭': 'wurst,würstchen,sausage',
	'🐟': 'fisch,lachs,forelle,thunfisch,fischstäbchen,fish,salmon,tuna,fish fingers',
	'🦐': 'garnele,shrimp,prawn',
	'🥛': 'milch,hafermilch,joghurt,quark,skyr,sahne,schmand,milk,yoghurt,yogurt,cream',
	'🧈': 'butter,margarine',
	'🧀': 'käse,mozzarella,parmesan,feta,gouda,frischkäse,cheese',
	'🥚': 'ei,eier,egg,eggs',
	'🍝': 'nudel,nudeln,spaghetti,pasta,penne,lasagneplatte,noodle,lasagne sheets',
	'🍚': 'reis,milchreis,couscous,bulgur,quinoa,rice',
	'🌾': 'mehl,haferflocken,flour,oats',
	'🥣': 'müsli,cornflakes,cereal',
	'🧂': 'salz,pfeffer,gewürz,zimt,salt,spice,cinnamon',
	'🫒': 'olive,öl,olivenöl,rapsöl,sonnenblumenöl,oil,olive oil',
	'🍯': 'honig,honey',
	'🥫': 'konserve,soße,sauce,ketchup,brühe,dosentomaten,stock',
	'🥜': 'nüsse,nuss,mandel,erdnussbutter,nuts,almond,peanut butter',
	'🍫': 'schokolade,nutella,chocolate',
	'🍪': 'keks,cookie,biscuit',
	'🍬': 'gummibärchen,bonbon,sweets',
	'🍟': 'pommes,chips,crisps,fries',
	'🍕': 'pizza',
	'🍨': 'eis,ice cream',
	'💧': 'wasser,sprudel,mineralwasser,water',
	'🧃': 'saft,apfelsaft,orangensaft,schorle,juice',
	'🥤': 'limo,limonade,cola,fanta,sprite,lemonade',
	'🍺': 'bier,beer',
	'🍷': 'wein,wine',
	'🍾': 'sekt',
	'☕': 'kaffee,kaffeebohne,espresso,coffee,coffee bean',
	'🍵': 'tee,tea',
	'🧻': 'klopapier,toilettenpapier,küchenrolle,taschentuch,taschentücher,toilet paper,kitchen roll,tissues',
	'🗑️': 'müllbeutel,müllsäcke,bin bags',
	'🧽': 'schwamm,schwämme,sponge',
	'🧴': 'spülmittel,shampoo,duschgel,creme,sonnencreme,shower gel,sunscreen,washing-up liquid',
	'🧺': 'waschmittel,weichspüler,detergent',
	'🧼': 'seife,soap',
	'🪥': 'zahnpasta,zahnbürste,toothpaste,toothbrush',
	'🪒': 'rasierer,razor',
	'🩹': 'pflaster,plasters',
	'🔋': 'batterie,battery,batteries',
	'🕯️': 'kerze,candle',
	'🐱': 'katzenfutter,katzenstreu,cat food',
	'🐶': 'hundefutter,dog food',
})

/** @param id category id, empty for "Other" */
export function categoryIcon(id: string): string {
	return CATEGORY_ICONS[id] ?? mdiBasketOutline
}

/** @param name item name */
export function itemEmoji(name: string): string | undefined {
	return findWord(name, EMOJI)
}
