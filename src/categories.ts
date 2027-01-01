/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Category, Item } from './types.ts'

/** Keys are the ids of the starter categories in lib/Service/SyncService.php */
const WORDS: Record<string, string> = {
	produce: 'apfel,äpfel,birne,banane,orange,mandarine,zitrone,limette,traube,beere,kirsche,pfirsich,nektarine,pflaume,zwetschge,melone,ananas,mango,kiwi,avocado,tomate,gurke,paprika,zucchini,aubergine,kürbis,kartoffel,möhre,karotte,zwiebel,schalotte,knoblauch,ingwer,lauch,porree,sellerie,brokkoli,blumenkohl,kohl,kohlrabi,spinat,mangold,salat,rucola,pilz,champignon,radieschen,rettich,rote bete,spargel,fenchel,bohne,zuckerschote,petersilie,basilikum,schnittlauch,dill,koriander,minze,rosmarin,thymian,obst,gemüse,'
		+ 'apple,pear,banana,lemon,lime,grape,berry,berries,cherry,cherries,peach,plum,pineapple,tomato,cucumber,pepper,courgette,eggplant,pumpkin,potato,carrot,onion,garlic,ginger,leek,celery,broccoli,cauliflower,cabbage,spinach,salad,lettuce,mushroom,radish,asparagus,bean,parsley,basil,cilantro,mint,fruit,vegetable',
	bread: 'brot,brötchen,semmel,toast,baguette,brezel,croissant,kuchen,hefezopf,tortilla,wrap,fladenbrot,bread,roll,bun,bagel,pretzel,cake',
	meat: 'fleisch,hack,hackfleisch,gehacktes,hähnchen,huhn,pute,brust,keule,filet,rind,schwein,schnitzel,steak,gulasch,wurst,würstchen,schinken,salami,speck,aufschnitt,fisch,lachs,forelle,garnele,leberkäse,frikadelle,meat,minced meat,mince,chicken,turkey,beef,pork,sausage,ham,bacon,fish,salmon,shrimp,prawn',
	dairy: 'milch,hafermilch,butter,margarine,käse,mozzarella,parmesan,feta,gouda,quark,joghurt,skyr,sahne,schmand,crème fraîche,creme fraiche,frischkäse,ei,eier,tofu,hefe,pudding,milk,cheese,yoghurt,yogurt,cream,egg,eggs,yeast',
	pantry: 'nudel,nudeln,spaghetti,pasta,penne,lasagneplatte,reis,couscous,bulgur,quinoa,linse,kichererbse,kidneybohne,mehl,zucker,salz,pfeffer,paprikapulver,gewürz,curry,zimt,backpulver,vanillezucker,natron,öl,olivenöl,rapsöl,sonnenblumenöl,essig,senf,ketchup,mayonnaise,sojasauce,soße,sauce,brühe,tomatenmark,passata,passierte tomaten,gehackte tomaten,kokosmilch,mais,thunfisch,olive,gewürzgurke,müsli,haferflocken,cornflakes,honig,marmelade,nutella,erdnussbutter,schokolade,keks,chips,gummibärchen,nüsse,nuss,mandel,rosine,zwieback,knäckebrot,apfelmus,tahini,konserve,dosentomaten,'
		+ 'noodle,rice,lentil,chickpea,flour,sugar,salt,spice,cinnamon,baking powder,oil,olive oil,vinegar,mustard,soy sauce,stock,tomato paste,chopped tomatoes,coconut milk,sweetcorn,tuna,cereal,oats,honey,jam,peanut butter,chocolate,cookie,biscuit,crisps,nuts,almond,raisin,apple sauce,lasagne sheets',
	frozen: 'eis,tiefkühl,tk,fischstäbchen,pizza,pommes,ice cream,frozen,fish fingers,fries',
	drinks: 'wasser,sprudel,mineralwasser,saft,apfelsaft,orangensaft,schorle,limo,limonade,cola,fanta,sprite,bier,wein,sekt,kaffee,kaffeebohne,espresso,tee,kakao,sirup,water,juice,lemonade,beer,wine,coffee,coffee bean,tea,cocoa',
	household: 'klopapier,toilettenpapier,küchenrolle,taschentuch,taschentücher,müllbeutel,müllsäcke,spülmittel,spülmaschinentabs,tabs,waschmittel,weichspüler,putzmittel,reiniger,schwamm,schwämme,alufolie,frischhaltefolie,backpapier,seife,shampoo,duschgel,zahnpasta,zahnbürste,deo,creme,sonnencreme,rasierer,windel,feuchttücher,pflaster,batterie,kerze,katzenfutter,hundefutter,katzenstreu,toilet paper,kitchen roll,tissues,bin bags,washing-up liquid,dishwasher tablets,detergent,cleaner,sponge,foil,baking paper,soap,shower gel,toothpaste,toothbrush,sunscreen,razor,nappies,diapers,plasters,battery,batteries,candle,cat food,dog food',
}
const LIST = Object.entries(WORDS).flatMap(([id, words]) => words.split(',').map((word) => ({ id, word })))
const IN_TINS = /\b(?:dosen?|glas|gläser|tins?|cans?|jars?)\b/iu
const ENDING = /^(?:n|en|e|er|s|es)?(?![\p{L}])/u

/**
 * Finds the word a name ends with: "Apfelsaft" is a juice and "Tomatenmark" is not a tomato.
 * In both languages the last word says what it is.
 *
 * @param name item name
 */
function fromWords(name: string): string | undefined {
	const text = name.toLowerCase()
	if (/^(?:tk|frozen|tiefkühl)(?![\p{L}])/u.test(text) || text.startsWith('tiefkühl')) {
		return 'frozen'
	}
	let best: { id: string, end: number, length: number } | undefined
	for (const { id, word } of LIST) {
		for (let start = text.indexOf(word); start !== -1; start = text.indexOf(word, start + 1)) {
			const end = start + word.length
			const startsWord = start === 0 || !/[\p{L}]/u.test(text[start - 1]!)
			// Short words hide in others ("ei" in "Fleisch", "tea" in "steak"), long ones may be the end of a compound
			if (!ENDING.test(text.slice(end)) || (!startsWord && word.length < 4)) {
				continue
			}
			if (!best || end > best.end || (end === best.end && word.length > best.length)) {
				best = { id, end, length: word.length }
			}
		}
	}
	return best?.id
}

/**
 * What was chosen for this name last time, else a guess, else empty for "Other"
 *
 * @param item name and amount of the new item
 * @param item.name item name
 * @param item.amount amount, "2 tins" is a hint
 * @param items all known items, also removed ones
 * @param categories categories in use
 */
export function findCategory({ name, amount }: { name: string, amount: string }, items: Item[], categories: Category[]): string {
	const inUse = new Set(categories.map(({ id }) => id))
	const key = name.toLowerCase()
	const last = items
		.filter((item) => inUse.has(item.categoryId) && item.name.toLowerCase() === key)
		.sort((a, b) => b.createdAt - a.createdAt)[0]
	if (last) {
		return last.categoryId
	}
	let id = fromWords(name)
	if (IN_TINS.test(amount) && (id === undefined || id === 'produce' || id === 'meat')) {
		id = 'pantry'
	}
	return id !== undefined && inUse.has(id) ? id : ''
}
