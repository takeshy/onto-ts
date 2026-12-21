---
type: Ontology
title: "Order lines"
---

Add two order lines. Enter each product price and confirm that the list of lines is complete.

```jsonld
{
  "@context": {
    "owl": "http://www.w3.org/2002/07/owl#",
    "rdfs": "http://www.w3.org/2000/01/rdf-schema#",
    "xsd": "http://www.w3.org/2001/XMLSchema#",
    "skos": "http://www.w3.org/2004/02/skos/core#",
    "dct": "http://purl.org/dc/terms/",
    "onto": "https://github.com/takeshy/onto-ts#",
    "ex": {
      "@id": "https://example.org/order#",
      "@prefix": true
    }
  },
  "@graph": [
    {
      "@id": "https://example.org/order#",
      "@type": "owl:Ontology",
      "dct:title": "Order lines"
    },
    {
      "@id": "ex:lines",
      "@type": "owl:ObjectProperty",
      "rdfs:range": {
        "@id": "ex:Line"
      },
      "onto:multiple": true
    },
    {
      "@id": "ex:product",
      "@type": [
        "owl:ObjectProperty",
        "owl:FunctionalProperty"
      ],
      "rdfs:range": {
        "@id": "ex:Product"
      }
    },
    {
      "@id": "ex:quantity",
      "@type": [
        "owl:DatatypeProperty",
        "owl:FunctionalProperty"
      ],
      "rdfs:range": {
        "@id": "xsd:integer"
      }
    },
    {
      "@id": "ex:price",
      "@type": [
        "owl:DatatypeProperty",
        "owl:FunctionalProperty"
      ],
      "rdfs:range": {
        "@id": "xsd:integer"
      }
    },
    {
      "@id": "ex:Order",
      "@type": "owl:Class",
      "onto:property": [
        {
          "@id": "ex:lines"
        }
      ]
    },
    {
      "@id": "ex:Line",
      "@type": "owl:Class",
      "onto:property": [
        {
          "@id": "ex:product"
        },
        {
          "@id": "ex:quantity"
        }
      ]
    },
    {
      "@id": "ex:Product",
      "@type": "owl:Class",
      "onto:property": [
        {
          "@id": "ex:price"
        }
      ]
    },
    {
      "@id": "ex:Pair",
      "@type": "owl:Class",
      "skos:prefLabel": "Exactly two lines",
      "rdfs:subClassOf": [
        {
          "@id": "ex:Order"
        }
      ],
      "owl:equivalentClass": {
        "@type": "owl:Class",
        "owl:intersectionOf": {
          "@list": [
            {
              "@id": "ex:Order"
            },
            {
              "@type": "owl:Restriction",
              "owl:onProperty": {
                "@id": "ex:lines"
              },
              "owl:cardinality": {
                "@type": "xsd:nonNegativeInteger",
                "@value": "2"
              }
            }
          ]
        }
      }
    },
    {
      "@id": "ex:Expensive",
      "@type": "owl:Class",
      "skos:prefLabel": "Contains an item costing at least 5000",
      "rdfs:subClassOf": [
        {
          "@id": "ex:Order"
        }
      ],
      "owl:equivalentClass": {
        "@type": "owl:Class",
        "owl:intersectionOf": {
          "@list": [
            {
              "@id": "ex:Order"
            },
            {
              "@type": "owl:Restriction",
              "owl:onProperty": {
                "@id": "ex:lines"
              },
              "owl:someValuesFrom": {
                "@type": "owl:Restriction",
                "owl:onProperty": {
                  "@id": "ex:product"
                },
                "owl:someValuesFrom": {
                  "@type": "owl:Restriction",
                  "owl:onProperty": {
                    "@id": "ex:price"
                  },
                  "owl:someValuesFrom": {
                    "@type": "rdfs:Datatype",
                    "owl:onDatatype": {
                      "@id": "xsd:integer"
                    },
                    "owl:withRestrictions": {
                      "@list": [
                        {
                          "xsd:minInclusive": 5000
                        }
                      ]
                    }
                  }
                }
              }
            }
          ]
        }
      }
    }
  ]
}
```

```json
{
  "individuals": {
    "item_lines_1_product": {
      "values": {
        "price": 5000
      },
      "types": [
        "Product"
      ]
    },
    "item_lines_product": {
      "values": {
        "price": 99
      },
      "types": [
        "Product"
      ]
    },
    "item_lines_1": {
      "values": {
        "quantity": 2,
        "product": "item_lines_1_product"
      },
      "types": [
        "Line"
      ]
    },
    "item_lines": {
      "values": {
        "quantity": 1,
        "product": "item_lines_product"
      },
      "types": [
        "Line"
      ]
    },
    "item": {
      "values": {
        "lines": [
          "item_lines",
          "item_lines_1"
        ]
      },
      "types": [
        "Order"
      ],
      "closed": [
        "lines"
      ]
    }
  },
  "different": [
    [
      "item_lines",
      "item_lines_1"
    ]
  ],
  "expected": {
    "item": {
      "Pair": "entailed",
      "Expensive": "entailed"
    }
  }
}
```
